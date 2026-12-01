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

const VEC3_CALLS = /\b(abs|normalize|cross|reflect|vec3)\s*\(/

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
  const lines = code.split('\n')
  lines.forEach((line, i) => {
    const decl = line.match(/\bvec2\s+(\w+)\s*=\s*(.+)$/)
    if (decl) {
      const rhs = decl[2]
      if (VEC3_CALLS.test(rhs) && !/\b(vec2|float)\s*\(/.test(rhs)) {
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
