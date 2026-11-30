import { useMemo } from 'react'
import type { Quality } from '../../types/scene'

interface StageLightProps {
  /** 展台半宽（世界单位）。用来反算阴影相机范围与光源距离，保证四个场景一致。 */
  half: number
  /** 光照方向：从场景中心指向光源，长度无所谓，内部会归一化。 */
  direction: readonly [number, number, number]
  color?: string
  intensity?: number
  quality?: Quality
}

/**
 * 展台主光（带方向阴影）。
 *
 * 为什么单独抽出来：
 *   1. 四个场景的主光方向/颜色不同，但「阴影相机怎么套住展台」是同一套算法——
 *      范围按 halfSize 反算，换场景不用重新调。
 *   2. 阴影贴图分辨率随画质档变化（1024/1536/2048），其余参数保持常量，
 *      避免每个场景各写一遍导致观感不一致。
 *
 * 关键参数说明：
 *   - `shadow.camera` 用正交范围 ±half*1.45：刚好罩住展台与地表隆起，
 *     范围越大阴影越糊（同样分辨率下每个纹素覆盖的面积更大）。
 *   - `normalBias 0.035` 是斜面上最常见的漏光/自阴影闪烁的解法；
 *     `bias -0.0006` 再压一点 peter-panning。
 *   - 光源距离按 half*4.2 拉远，保持方向不变、阴影透视近似正交。
 */
export default function StageLight({
  half,
  direction,
  color = '#ffffff',
  intensity = 1,
  quality = 'high',
}: StageLightProps) {
  const { position, reach, far, mapSize } = useMemo(() => {
    const length = Math.hypot(direction[0], direction[1], direction[2]) || 1
    const reach = Math.max(half * 1.45, 6)
    const distance = Math.max(half * 4.2, reach * 2)
    const position: [number, number, number] = [
      (direction[0] / length) * distance,
      (direction[1] / length) * distance,
      (direction[2] / length) * distance,
    ]
    const far = distance * 2.6
    const mapSize = quality === 'low' ? 1024 : quality === 'medium' ? 1536 : 2048
    return { position, reach, far, mapSize }
  }, [half, direction, quality])

  return (
    <directionalLight
      castShadow
      position={position}
      intensity={intensity}
      color={color}
      shadow-mapSize={[mapSize, mapSize]}
      shadow-camera-left={-reach}
      shadow-camera-right={reach}
      shadow-camera-top={reach}
      shadow-camera-bottom={-reach}
      shadow-camera-near={1}
      shadow-camera-far={far}
      shadow-bias={-0.0006}
      shadow-normalBias={0.035}
      shadow-radius={quality === 'low' ? 2 : 3}
    />
  )
}
