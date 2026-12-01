import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import type { Quality } from '../types/scene'

/**
 * 程序化 IBL 环境（对应 ROADMAP T7 / R2-C2）。
 *
 * 为什么需要它：本项目所有材质都是 `MeshStandardMaterial`，但此前 `scene.environment`
 * 为 null —— 玻璃幕墙、金属、湿地、水面这些「低粗糙度 + 金属度」的表面没有东西可反射，
 * 只能靠自发光和菲涅尔硬凑，看起来就是「平涂塑料」。
 *
 * 这里用 drei 的 `<Environment>` 现场渲染一组方形灯（Lightformer）并烘成 PMREM，
 * 完全不依赖外部 HDR 文件（离线可跑、也不占包体）。环境只作为反射源，
 * `background={false}` 保证不覆盖各场景自己的天空/雾。
 *
 * `environmentIntensity` 压到 0.4：环境光只是「补反射信号」，主光仍是 StageLight，
 * 否则四场景的整体曝光会被抬高一档。
 */
export default function ViewportEnvironment({ quality }: { quality: Quality }) {
  const scene = useThree((state) => state.scene)

  useEffect(() => {
    const previous = scene.environmentIntensity
    scene.environmentIntensity = 0.4
    return () => {
      scene.environmentIntensity = previous
    }
  }, [scene])

  return (
    <Environment resolution={quality === 'low' ? 64 : 128} frames={1} background={false}>
      {/* 顶部大面光：模拟天空穹顶的柔光，给玻璃/水面一个亮的天光反射 */}
      <Lightformer
        form="rect"
        intensity={2.6}
        color="#dceeff"
        scale={[10, 10, 1]}
        position={[0, 8, -2]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      {/* 左侧冷光：与 StageLight 的主光方向配合，制造一侧的冷色高光 */}
      <Lightformer
        form="rect"
        intensity={1.2}
        color="#8fc6ff"
        scale={[7, 7, 1]}
        position={[-8, 3, 3]}
        rotation={[0, Math.PI / 2, 0]}
      />
      {/* 右侧暖光：城市霓虹/自然夕阳的暖侧，避免反射全是单一冷色 */}
      <Lightformer
        form="rect"
        intensity={0.9}
        color="#ffb277"
        scale={[6, 6, 1]}
        position={[8, 2, -3]}
        rotation={[0, -Math.PI / 2, 0]}
      />
      {/* 地面暗反射：让金属/玻璃朝下的一面不会反射成纯黑 */}
      <Lightformer
        form="ring"
        intensity={0.35}
        color="#2a3550"
        scale={8}
        position={[0, -6, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
    </Environment>
  )
}
