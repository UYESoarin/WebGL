/**
 * 鱼群的聚集（Boids）模拟。
 *
 * 三条规则来自 Craig Reynolds 1986 年的 Boids：
 *   1. 分离（separation）：靠太近就互相推开 —— 防止叠在一起；
 *   2. 对齐（alignment）：与邻居的平均速度趋于一致 —— 形成同向游动；
 *   3. 聚合（cohesion）：朝邻居的质心靠拢 —— 形成一团。
 * 再加两项外部力：
 *   4. 目标（seek）：整群朝一个缓慢移动的「巡游点」靠近 —— 让鱼群在展台里绕，
 *      而不是在原点附近打转；
 *   5. 边界（bounds）：接近展台边缘与水面/沙面时被推回来。
 *
 * 为什么用 CPU 而不是着色器：数量在 40–120 条量级，O(n²) 的邻居搜索每帧不到
 * 1 万次距离比较，CPU 完全够；放在 CPU 还能让「模式切换、数量变化、调参」
 * 立刻生效，不需要把状态搬进 GPU 纹理。
 *
 * 时间是**确定性**的：所有随机初值来自 mulberry32，同一数量下每次进入场景
 * 都是同一群鱼，便于截图对比。
 */

/** 分离半径（作者尺度：鱼体长约 1 单位） */
const SEPARATION_RADIUS = 1.9
/** 对齐半径 */
const ALIGN_RADIUS = 3.4
/** 聚合半径 */
const COHESION_RADIUS = 6.0

const MIN_SPEED = 1.9
const MAX_SPEED = 5.2

export interface FlockBounds {
  /** 水平半径上限（超出会被推回） */
  radius: number
  /** 最低高度（沙面之上） */
  floor: number
  /** 最高高度（水面之下） */
  ceiling: number
}

export class FishFlock {
  readonly count: number
  /** 位置：每个鱼 3 个分量，平铺存放 */
  readonly positions: Float32Array
  /** 速度：每个鱼 3 个分量 */
  readonly velocities: Float32Array
  /** 上一帧朝向（用来算转弯侧倾） */
  readonly previousDirections: Float32Array

  constructor(count: number, random: () => number) {
    const n = Math.max(count, 1)
    this.count = n
    this.positions = new Float32Array(n * 3)
    this.velocities = new Float32Array(n * 3)
    this.previousDirections = new Float32Array(n * 3)

    for (let i = 0; i < n; i += 1) {
      // 初始分布：一个偏扁的球形鱼群，整体偏高（参照图里鱼群在中上层水体）
      const angle = random() * Math.PI * 2
      const radius = Math.sqrt(random()) * 5.5
      const i3 = i * 3
      this.positions[i3] = Math.cos(angle) * radius
      this.positions[i3 + 1] = 4.0 + (random() - 0.5) * 2.4
      this.positions[i3 + 2] = Math.sin(angle) * radius

      const heading = random() * Math.PI * 2
      const speed = 2.6 + random() * 0.8
      this.velocities[i3] = Math.cos(heading) * speed
      this.velocities[i3 + 1] = (random() - 0.5) * 0.3
      this.velocities[i3 + 2] = Math.sin(heading) * speed
      this.previousDirections[i3] = this.velocities[i3]
      this.previousDirections[i3 + 1] = this.velocities[i3 + 1]
      this.previousDirections[i3 + 2] = this.velocities[i3 + 2]
    }
  }

  /**
   * 推进一步。
   *
   * @param dt       秒（调用方需 clamp，避免切后台回来时一大步把鱼群炸开）
   * @param target   全场共用的巡游点
   * @param time     累计时间（用于每鱼不同相位的漫游扰动）
   * @param speedMul 面板上的速度倍率
   * @param bounds   活动范围
   */
  step(
    dt: number,
    target: { x: number; y: number; z: number },
    time: number,
    speedMul: number,
    bounds: FlockBounds,
  ): void {
    const p = this.positions
    const v = this.velocities
    const prev = this.previousDirections
    const n = this.count

    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3
      const px = p[i3]
      const py = p[i3 + 1]
      const pz = p[i3 + 2]

      let separationX = 0
      let separationY = 0
      let separationZ = 0
      let alignmentX = 0
      let alignmentY = 0
      let alignmentZ = 0
      let cohesionX = 0
      let cohesionY = 0
      let cohesionZ = 0
      let alignCount = 0
      let cohesionCount = 0

      for (let j = 0; j < n; j += 1) {
        if (j === i) continue
        const j3 = j * 3
        const dx = p[j3] - px
        const dy = p[j3 + 1] - py
        const dz = p[j3 + 2] - pz
        const distanceSq = dx * dx + dy * dy + dz * dz
        if (distanceSq > COHESION_RADIUS * COHESION_RADIUS || distanceSq < 1e-8) continue

        cohesionX += dx
        cohesionY += dy
        cohesionZ += dz
        cohesionCount += 1

        const distance = Math.sqrt(distanceSq)
        if (distance < ALIGN_RADIUS) {
          alignmentX += v[j3]
          alignmentY += v[j3 + 1]
          alignmentZ += v[j3 + 2]
          alignCount += 1
        }
        if (distance < SEPARATION_RADIUS) {
          // 1/d² 的推力：贴得越近推得越狠，避免「鱼穿鱼」
          const push = 1 / (distanceSq * 2.2)
          separationX -= dx * push
          separationY -= dy * push
          separationZ -= dz * push
        }
      }

      let ax = separationX * 26
      let ay = separationY * 26
      let az = separationZ * 26

      if (cohesionCount > 0) {
        ax += (cohesionX / cohesionCount) * 0.55
        ay += (cohesionY / cohesionCount) * 0.55
        az += (cohesionZ / cohesionCount) * 0.55
      }
      if (alignCount > 0) {
        ax += (alignmentX / alignCount - v[i3]) * 1.35
        ay += (alignmentY / alignCount - v[i3 + 1]) * 1.35
        az += (alignmentZ / alignCount - v[i3 + 2]) * 1.35
      }

      // 朝巡游点：方向归一化后给一个固定大小的吸引，避免远处鱼被「拽」得过猛
      const toTargetX = target.x - px
      const toTargetY = target.y - py
      const toTargetZ = target.z - pz
      const targetDistance = Math.hypot(toTargetX, toTargetY, toTargetZ) + 1e-6
      const seek = targetDistance > 2.5 ? 1.15 : 0.2
      ax += (toTargetX / targetDistance) * seek
      ay += (toTargetY / targetDistance) * seek
      az += (toTargetZ / targetDistance) * seek

      // 每鱼不同相位的漫游扰动：让鱼群边缘有「个体游动」而不是整块刚性移动
      const wanderPhase = time * 0.9 + i * 1.7
      ax += Math.sin(wanderPhase) * 0.5
      ay += Math.cos(wanderPhase * 0.7 + 1.3) * 0.22
      az += Math.cos(wanderPhase * 1.1 + 2.1) * 0.5

      // 边界与上下限：越界时给一个指向场心的推力（后面还有硬钳位兜底，
      // 因为「聚合 + 追逐巡游点」的合力可能比这个推力更猛）
      const horizontal = Math.hypot(px, pz)
      if (horizontal > bounds.radius * 0.82) {
        const inward = (horizontal - bounds.radius * 0.82) * 6.5
        ax -= (px / horizontal) * inward
        az -= (pz / horizontal) * inward
      }
      if (py < bounds.floor + 0.6) ay += (bounds.floor + 0.6 - py) * 8.0
      if (py > bounds.ceiling - 0.6) ay -= (py - bounds.ceiling + 0.6) * 8.0

      // 积分（半隐式欧拉）：速度受限于 [MIN_SPEED, MAX_SPEED]
      let vx = v[i3] + ax * dt * speedMul
      let vy = v[i3 + 1] + ay * dt * speedMul
      let vz = v[i3 + 2] + az * dt * speedMul

      const speed = Math.hypot(vx, vy, vz)
      if (speed > MAX_SPEED) {
        const k = MAX_SPEED / speed
        vx *= k
        vy *= k
        vz *= k
      } else if (speed < MIN_SPEED) {
        const k = MIN_SPEED / (speed + 1e-6)
        vx *= k
        vy *= k
        vz *= k
      }

      // 位置按速度推进（speedMul 已进入加速度与速度上限，这里用真实 dt）
      let nx = px + vx * dt
      let ny = py + vy * dt
      let nz = pz + vz * dt

      // 硬钳位：模拟的是「鱼群在展台内游」，越界时把位置投影回边界，
      // 并抵消掉朝外的速度分量（否则下一帧还会继续往外冲）。
      const newHorizontal = Math.hypot(nx, nz)
      if (newHorizontal > bounds.radius && newHorizontal > 1e-6) {
        const k = bounds.radius / newHorizontal
        nx *= k
        nz *= k
        const outward = vx * (nx / bounds.radius) + vz * (nz / bounds.radius)
        if (outward > 0) {
          vx -= (outward * nx) / bounds.radius
          vz -= (outward * nz) / bounds.radius
        }
      }
      if (ny < bounds.floor) {
        ny = bounds.floor
        if (vy < 0) vy *= -0.35
      } else if (ny > bounds.ceiling) {
        ny = bounds.ceiling
        if (vy > 0) vy *= -0.35
      }

      p[i3] = nx
      p[i3 + 1] = ny
      p[i3 + 2] = nz

      prev[i3] = vx
      prev[i3 + 1] = vy
      prev[i3 + 2] = vz
      v[i3] = vx
      v[i3 + 1] = vy
      v[i3 + 2] = vz
    }
  }
}
