import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * 场景环境探针：一次性的立方体环境捕获 → PMREM 预滤波 → 设为 scene.environment。
 *
 * 为什么能当作「反射」：城市是静态场景（楼、霓虹、空中轨道都不动），
 * 从街区中心低空渲染一张 Cubemap 就等价于「这个位置看到的整座城市」。
 * 经 PMREM 预滤波后，所有 PBR 材质都会按自己的 roughness 去采样它：
 *  · 幕墙 metalness 0.55 / roughness 0.22 → 映出对街的楼与霓虹；
 *  · 湿路面 metalness 0.24，积水处 roughness 只有 0.08 → 映出楼体轮廓与灯带。
 * 代价只有一次性的 6 次渲染（256²），之后每帧 0 开销。
 *
 * 与「镜像相机 + 半分辨率 RT」的平面反射相比：位置上固定在街区中心，
 * 相机移动时反射会有轻微偏移，但雨夜积水的观感完全够用，且不会与
 * EffectComposer 抢 renderTarget。
 */

const CAPTURE_SIZE = 256
const CAPTURE_FRAME = 3
const CAPTURE_POSITION = new THREE.Vector3(0, 5, 0)

export interface SceneProbeProps {
  /** 低画质档可关掉，省这一次性开销 */
  enabled?: boolean
}

export default function SceneProbe({ enabled = true }: SceneProbeProps) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const frame = useRef(0)
  const done = useRef(false)

  const target = useMemo(
    () =>
      new THREE.WebGLCubeRenderTarget(CAPTURE_SIZE, {
        type: THREE.HalfFloatType,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
      }),
    [],
  )
  const camera = useMemo(() => new THREE.CubeCamera(0.5, 300, target), [target])

  useFrame(() => {
    if (!enabled || done.current) return
    frame.current += 1
    if (frame.current < CAPTURE_FRAME) return
    done.current = true

    const previous = scene.environment
    // 捕获时先摘掉旧环境贴图，否则材质会采样到自己（出现黑块/自反馈）
    scene.environment = null

    camera.position.copy(CAPTURE_POSITION)
    camera.update(gl, scene)

    const pmrem = new THREE.PMREMGenerator(gl)
    pmrem.compileCubemapShader()
    const filtered = pmrem.fromCubemap(target.texture)
    pmrem.dispose()

    scene.environment = filtered.texture
    scene.environmentIntensity = 1.35
    // 保留旧引用以便热更新时不悬空
    void previous
  })

  return null
}
