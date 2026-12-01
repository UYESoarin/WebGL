import { useEffect } from 'react'
import Navbar from './Navbar'
import SceneSelector from './SceneSelector'
import HeroPlanet from './HeroPlanet'

export default function HomePage() {
  // 从场景页「返回」时地址为 /#explore，挂载后滚到场景选择区块；
  // 直接访问首页（无 hash）则停在 hero 首屏。
  useEffect(() => {
    const hash = window.location.hash.replace('#', '')
    if (!hash) return
    // hero 里的 <Canvas> 挂载后会再次改变布局高度，单次 rAF 可能被顶回顶部，
    // 因此 rAF 与 120ms 各滚一次（幂等，只会滚到同一位置）。
    const scroll = () => {
      const target = document.getElementById(hash)
      if (!target) return
      const top = target.getBoundingClientRect().top + window.scrollY
      window.scrollTo({ top, behavior: 'auto' })
    }
    requestAnimationFrame(scroll)
    const timer = window.setTimeout(scroll, 120)
    return () => window.clearTimeout(timer)
  }, [])

  const scrollToExplore = () => {
    document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="home-page">
      <Navbar />

      <section className="hero">
        <div className="hero-content">
          <span className="hero-eyebrow">WebGL · 实时渲染 · 四个技术切片</span>
          <h1 className="hero-title">VIEW</h1>
          <p className="hero-tagline">Visual Interactive Environment Worlds</p>
          <p className="hero-desc">
            四个独立场景、一套共享渲染管线：水下生态、自然地貌、未来城市与黑洞引力透镜。
            每个场景的成本都可量化——右下角的 FPS / DRAW / TRI 是实时数据。
          </p>
          <div className="hero-actions">
            <button className="hero-cta" onClick={scrollToExplore}>
              开始探索
            </button>
            <a className="hero-link" href="#about">
              了解实现 →
            </a>
          </div>
        </div>
        <HeroPlanet accent="#38bdf8" />
      </section>

      <SceneSelector />

      <section id="about" className="about">
        <h2>关于项目</h2>
        <p>
          VIEW 是一个运行在桌面浏览器中的实时三维场景渲染与交互展示系统，以分阶段方式掌握关键效果的算法、
          渲染原理与 Shader 实现。四个场景共享视口、相机、后处理与性能探针，内部效果各自独立实现。
        </p>
        <ul className="about-stack">
          <li>React + TypeScript + Vite</li>
          <li>Three.js + React Three Fiber + Drei</li>
          <li>Zustand 状态管理</li>
          <li>postprocessing（Bloom / 调色 / 暗角）</li>
        </ul>
        <p className="about-note">
          资源来源：当前全部为程序化生成，无外部美术资产（详见 docs/ASSET_CREDITS.md）。
        </p>
      </section>

      <footer className="footer">VIEW · WebGL 实时渲染实践 · 课程大作业</footer>
    </div>
  )
}
