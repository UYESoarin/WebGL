import { Suspense, lazy } from 'react'
import Navbar from './Navbar'
import SceneSelector from './SceneSelector'

/**
 * 首页星球是第二个 WebGL 上下文，且会把 R3F/three 拖进首页首屏。
 * 这里再包一层懒加载：首屏只出占位圆，渲染器分包在浏览器空闲时再取。
 */
const HeroPlanet = lazy(() => import('./HeroPlanet'))

export default function HomePage() {
  const scrollToExplore = () => {
    document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="home-page">
      <Navbar />

      <section className="hero">
        <div className="hero-content">
          <span className="hero-eyebrow">WebGL · 实时渲染</span>
          <h1 className="hero-title">VIEW</h1>
          <p className="hero-tagline">Visual Interactive Environment Worlds</p>
          <p className="hero-desc">
            {/* 独立场景 + 共享渲染管线 */}
          </p>
          <div className="hero-actions">
            <button className="hero-cta" onClick={scrollToExplore}>
              开始探索
            </button>
            <a className="hero-link" href="#about">
              了解更多 →
            </a>
          </div>
        </div>
        <Suspense fallback={<div className="hero-planet-fallback" aria-hidden="true" />}>
          <HeroPlanet accent="#38bdf8" />
        </Suspense>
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
          资源：程序化生成，无外部美术资产。
        </p>
      </section>

      <footer className="footer">VIEW · WebGL 实时渲染</footer>
    </div>
  )
}
