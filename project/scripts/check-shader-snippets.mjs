// 追加检查：GLSL 保留字 + 注入片段中的 varyings 声明一致性
// 现实事故：`float active = ...`、`float patch = ...`（patch 是 GLSL 4.x 细分关键字）都曾直接编译失败——(1) `float active = ...`（active 是保留字）直接编译失败；
// (2) 片元注入用到 vCausticWorldNormal 但只在顶点注入里声明了 varying，整块材质编译失败 → 网格消失。
import fs from 'node:fs'

const RESERVED = new Set([
  'active','asm','buffer','cast','class','common','coherent','patch','sample','subroutine','default','double','enum','extern',
  'external','filter','fixed','goto','half','hvec2','hvec3','hvec4','inline','input','interface',
  'long','namespace','noinline','output','partition','patch','public','readonly','resource',
  'restrict','sample','shared','short','sizeof','static','subroutine','superp','switch','template',
  'this','typedef','union','unsigned','using','volatile','writeonly','fvec2','fvec3','fvec4',
  'dvec2','dvec3','dvec4','sampler3DRect',
])

// three 注入的片元内建 varying（不在片段里声明也能用）
const THREE_FRAG_VARYINGS = new Set([
  'vUv','vUv1','vUv2','vUv3','vNormal','vViewPosition','vColor','vMapUv','vAlphaMapUv',
  'vLightMapUv','vAoMapUv','vBumpMapUv','vNormalMapUv','vDisplacementMapUv','vEmissiveMapUv',
  'vMetalnessMapUv','vRoughnessMapUv','vOpacityMapUv','vSpecularMapUv','vSpecularColorMapUv',
  'vClearcoatMapUv','vClearcoatNormalMapUv','vClearcoatRoughnessMapUv','vIridescenceMapUv',
  'vIridescenceThicknessMapUv','vSheenColorMapUv','vSheenRoughnessMapUv','vTransmissionMapUv',
  'vThicknessMapUv','vAttenuationDistance','vAttenuationColor','vFogDepth','vWorldPosition',
  'vInstanceColor','vHighPrecisionZW','vLinearDepth','vDepthMetric','vCameraFar','vPosition',
])

const FRAG_ANCHORS = /#include\s*<(color_fragment|emissivemap_fragment|metalnessmap_fragment|roughnessmap_fragment|opaque_fragment|map_fragment|normal_fragment_maps)>/

export function checkShaderSnippets(files, readFile) {
  let failed = 0
  const report = (msg) => {
    failed++
    console.log(msg)
  }
  for (const file of files) {
    const src = readFile(file)
    const re = /(\w+)\s*=\s*(?:\/\* glsl \*\/\s*)?`([\s\S]*?)`/g
    let m
    while ((m = re.exec(src))) {
      const name = m[1]
      const body = m[2]
      // 只处理注入片段：含 #include 且不含完整 main
      if (!/#include\s*</.test(body) || /void\s+main\s*\(/.test(body)) continue
      const label = `${file} :: ${name}`
      // 1) 保留字
      const declRe = /\b(?:float|int|uint|bool|vec[234]|ivec[234]|uvec[234]|mat[234](?:x[234])?)\s+(\w+)\b/g
      let d
      while ((d = declRe.exec(body))) {
        if (RESERVED.has(d[1])) report(`✗ 保留字 ${label}: 变量名 \`${d[1]}\` 是 GLSL 保留字`)
      }
      // 2) 片元注入里用到的 vXxx 必须在同一片段声明
      if (FRAG_ANCHORS.test(body) && !/void\s+main/.test(body)) {
        const declared = new Set()
        const vre = /varying\s+\w+\s+(\w+)\s*;/g
        let v
        while ((v = vre.exec(body))) declared.add(v[1])
        const useRe = /\bv[A-Z]\w*\b/g
        let u
        const seen = new Set()
        while ((u = useRe.exec(body))) {
          const id = u[0]
          if (seen.has(id)) continue
          seen.add(id)
          if (declared.has(id) || THREE_FRAG_VARYINGS.has(id)) continue
          report(`✗ 未声明 ${label}: 片元片段用到 varying \`${id}\`，但本片段没有 \`varying ... ${id};\``)
        }
      }
    }
  }
  return failed
}
