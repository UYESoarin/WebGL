// 开发期 GLSL 校验：语法解析 + 易错维度启发式检查
// 用法：node scripts/check-glsl.mjs
//
// 背景：本项目曾出现 `vec2 sp = abs(f)`（f 为 vec3）这类错误——它能通过 TypeScript、
// 也能通过「括号平衡」检查，但浏览器里着色器编译失败，整屏变黑。
// 这里用 @shaderfrog/glsl-parser 做真正的语法解析，并额外对几类高风险的
// vec3→vec2 赋值做启发式提示。
import fs from 'node:fs'
import path from 'node:path'
import { parser } from '@shaderfrog/glsl-parser'
import { checkShaderSnippets } from './check-shader-snippets.mjs'

const ROOT = path.resolve(import.meta.dirname, '..', 'src')

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(p))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p)
  }
  return out
}

const PRELUDE = `precision highp float;
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix;
uniform mat3 normalMatrix; uniform vec3 cameraPosition;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
varying vec2 vNdc;
`

const files = walk(ROOT)
const consts = new Map()
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const re = /(?:export\s+)?const\s+(\w+)\s*=\s*(?:\/\* glsl \*\/\s*)?`([\s\S]*?)`/g
  let m
  while ((m = re.exec(src))) consts.set(m[1], m[2])
}

function expand(body, depth = 0) {
  if (depth > 4) return body
  return body.replace(/\$\{(\w+)\}/g, (all, name) => {
    const v = consts.get(name)
    return v === undefined ? '' : expand(v, depth + 1)
  })
}

const blocks = []
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const re = /(\w+)\s*=\s*(?:\/\* glsl \*\/\s*)?`([\s\S]*?)`/g
  let m
  while ((m = re.exec(src))) {
    const name = m[1]
    const body = expand(m[2])
    if (!/void\s+main\s*\(/.test(body)) continue
    blocks.push({ file, name, body })
  }
}

// 只对「确定返回 vec3/vec4」的写法告警：cross/reflect 恒为 vec3；
// abs/normalize 只有在参数是 vec3(...)/vec4(...) 或已知 vec3 变量时才是 vec3，
// 否则 normalize(vec2) 本身完全合法（曾因此误报 WaterSurface 的 `vec2 d = normalize(dir)`）。

// 作用域一致性检查：局部变量在同一分支里声明、却在 if/else 的另一支（或块外）使用，
// 语法解析能过、但 GPU 编译直接失败（整块材质消失）。本项目已发生两次：
//   - 水下 caustics 的 vCausticWorldNormal（varying 只在顶点声明）
//   - 水下 WaterSurface 的 ripple2（只在 if (eyeBelow) 里声明，else 分支使用）
// 这里做一次轻量的花括号作用域扫描：声明所在作用域必须包含每一次使用。
const GLSL_TYPE_DECL = /\b(?:float|int|uint|bool|vec2|vec3|vec4|ivec2|ivec3|ivec4|mat2|mat3|mat4|sampler2D|samplerCube|struct)\s+(\w+)\s*(?:=|;)/g

function stripGlslComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '')
}

function checkLocalScopes(code) {
  const clean = stripGlslComments(code)
  const n = clean.length
  const stackAt = new Array(n)
  const stack = []
  let frameId = 0
  for (let i = 0; i < n; i++) {
    const ch = clean[i]
    stackAt[i] = stack.slice()
    if (ch === '{') {
      stack.push(++frameId)
    } else if (ch === '}') {
      stack.pop()
    }
  }
  // 声明位置
  const decl = new Map() // name -> { frame, index }
  GLSL_TYPE_DECL.lastIndex = 0
  let m
  while ((m = GLSL_TYPE_DECL.exec(clean))) {
    const name = m[1]
    const idx = m.index
    const frames = stackAt[idx] || []
    if (frames.length === 0) continue // 全局声明（uniform / 函数内联前）不检查
    if (!decl.has(name)) decl.set(name, { frame: frames[frames.length - 1], index: idx })
  }
  if (decl.size === 0) return []
  // 全局同名声明（多个函数或不同分支重复声明同名变量）→ 跳过，避免影子变量误报
  const globalNames = new Set()
  for (const [name, info] of decl) {
    if (info.frame === undefined) globalNames.add(name)
  }
  const problems = []

  const identRe = /[A-Za-z_]\w*/g
  identRe.lastIndex = 0
  while ((m = identRe.exec(clean))) {
    const name = m[1]
    const info = decl.get(name)
    if (!info) continue
    if (m.index === info.index) continue // 声明本身
    const frames = stackAt[m.index] || []
    if (!frames.includes(info.frame)) {
      problems.push({ name, index: m.index, declIndex: info.index })
    }
  }
  // 去重（同一变量同一行多次使用只报一次）
  const seen = new Set()
  return problems.filter((p) => {
    const key = `${p.name}:${p.declIndex}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}


// 未声明 uniform / varying 检查：着色器里用了 uXxx / vXxx，但本翻译单元没有对应声明。
// 典型事故：给顶点加 `uniform float uFoo;` 却忘了给片元加 → 片元里的 uFoo 变成
// undeclared identifier，整块材质编译失败（画面里该物体直接消失）。
function checkUndeclaredUniforms(code) {
  const clean = stripGlslComments(code)
  const declared = new Set()
  const declRe = /\b(?:uniform|varying|attribute)\s+\w+\s+(\w+)/g
  let m
  while ((m = declRe.exec(clean))) declared.add(m[1])
  GLSL_TYPE_DECL.lastIndex = 0
  while ((m = GLSL_TYPE_DECL.exec(clean))) declared.add(m[1])
  // 函数名与参数名（避免把 vec3 uFoo 之类的参数误判）
  const fnRe = /\b\w+\s+(\w+)\s*\(([^)]*)\)\s*\{/g
  while ((m = fnRe.exec(clean))) {
    declared.add(m[1])
    for (const param of m[2].split(',')) {
      const pm = param.match(/(\w+)\s*$/)
      if (pm) declared.add(pm[1])
    }
  }
  const problems = []
  const useRe = /\b([uv][A-Z]\w*)\b/g
  while ((m = useRe.exec(clean))) {
    const name = m[1]
    if (!declared.has(name)) problems.push(name)
  }
  return [...new Set(problems)]
}

// GLSL ES 3.0 的保留字里，最容易被当成变量名用的是这几个。
// 典型事故：`float flat = ...` —— glsl-parser 能过，浏览器才报
// `ERROR: 0:xxx: 'flat': syntax error`，整条后处理 pass 失效（painterly 踩过）。
const GLSL_RESERVED = new Set([
  'flat', 'smooth', 'noperspective', 'highp', 'mediump', 'lowp', 'precise', 'centroid', 'sample',
])

function checkReservedNames(code) {
  const clean = stripGlslComments(code)
  const hits = []
  const re = /\b(?:float|int|uint|bool|vec2|vec3|vec4|ivec2|ivec3|ivec4|mat2|mat3|mat4)\s+([A-Za-z_]\w*)\s*(?:=|;|,)/g
  let m
  while ((m = re.exec(clean))) {
    if (GLSL_RESERVED.has(m[1])) hits.push(m[1])
  }
  return hits
}

const VEC3_SURE = /\b(cross|reflect|refract|faceforward)\s*\(/
const VEC3_FROM_CTOR = /\b(abs|normalize|max|min|mix|clamp|smoothstep|step)\s*\(\s*vec[34]\s*\(/
const VEC3_FROM_VEC3_IDENT = /\b(abs|normalize)\s*\(\s*(vNormalW|vWorld|vWorldPos|vCausticWorldPos|position|normal|transformed|instanceMatrix)\s*\)/

let failed = 0
for (const b of blocks) {
  const code = b.body.replace(/^[ \t]*#.*$/gm, '')
  const label = `${path.relative(ROOT, b.file)} :: ${b.name}`
  try {
    parser.parse(PRELUDE + code, { quiet: true })
  } catch (err) {
    failed++
    console.log(`✗ 语法 ${label}\n   ${String(err.message).slice(0, 200)}`)
    continue
  }
  const undeclared = checkUndeclaredUniforms(code)
  for (const name of undeclared) {
    failed++
    console.log(`✗ 未声明 ${label}: ${name} 被使用，但本翻译单元没有 uniform/varying 声明`)
    console.log('   提示：顶点与片元的 uniform 需要各自声明一次')
  }

  const reserved = checkReservedNames(code)
  for (const name of reserved) {
    failed++
    console.log(`✗ 保留字 ${label}: 变量名 "${name}" 是 GLSL 保留字（插值限定符），编译必然失败`)
    console.log('   提示：改名为 flatness / smoothness 之类')
  }

  const scopeProblems = checkLocalScopes(code)
  for (const p of scopeProblems) {
    const lineNo = code.slice(0, p.declIndex).split('\n').length
    const useLine = code.slice(0, p.index).split('\n').length
    failed++
    console.log(`✗ 作用域 ${label}: 变量 ${p.name} 声明在第 ${lineNo} 行（块内），却在第 ${useLine} 行（块外/另一分支）被使用`)
    console.log('   提示：把声明提到 if/else 之前，或在两支里各自声明')
  }

  const lines = code.split('\n')
  lines.forEach((line, i) => {
    const decl = line.match(/\bvec2\s+(\w+)\s*=\s*(.+)$/)
    if (decl) {
      const rhs = decl[2]
      const sureVec3 = VEC3_SURE.test(rhs) || VEC3_FROM_CTOR.test(rhs) || VEC3_FROM_VEC3_IDENT.test(rhs)
      if (sureVec3 && !/\b(vec2|float)\s*\(/.test(rhs)) {
        failed++
        console.log(`✗ 维度 ${label}:${i + 1}  ${line.trim()}`)
        console.log('   提示：abs/normalize/cross/vec3 返回 vec3，赋给 vec2 前要用 .xy')
      }
    }
    // const 初始化必须是「常量表达式」；一旦里面出现 pow/sin/mix 这类函数调用，
    // 几乎必然是编译错误（表现为该材质整块消失，控制台才有 Shader Error）。
    const constDecl = line.match(/\bconst\s+\w+\s+\w+\s*=\s*(.+)$/)
    if (constDecl && /\b(pow|sin|cos|tan|exp|log|sqrt|mix|clamp|smoothstep|step|abs|normalize|dot|cross|length|reflect|texture2D|texture)\s*\(/.test(constDecl[1])) {
      failed++
      console.log(`✗ 常量 ${label}:${i + 1}  ${line.trim()}`)
      console.log('   提示：const 初始化里不能调用函数，改成普通局部变量（去掉 const）')
    }
  })
}

// 注入片段检查：保留字 + 片元里 varyings 是否在本片段声明
failed += checkShaderSnippets(files, (f) => fs.readFileSync(f, 'utf8'))

console.log(`\nGLSL 完整单元 ${blocks.length} 个，问题 ${failed} 个`)
process.exit(failed > 0 ? 1 : 0)
