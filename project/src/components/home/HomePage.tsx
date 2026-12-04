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
        <p className="about-kicker">Exploring Real-Time Worlds</p>
        <h2>关于 VIEW</h2>
        <p>
          <strong>VIEW</strong> 是一个基于 Three.js 构建的实时 3D 场景展示项目，尝试将计算机图形学中的渲染技术
          与沉浸式视觉表达结合起来，探索实时渲染技术在风格化场景创作中的表现力。
        </p>

        <h3 className="about-subtitle">Tech Stack</h3>
        <ul className="about-stack">
          <li>React — 页面结构与交互界面</li>
          <li>TypeScript — 类型系统与工程组织</li>
          <li>Vite — 开发环境与构建工具</li>
          <li>Three.js — 3D 场景、几何体、材质与渲染</li>
          <li>React Three Fiber — React 生态下的 Three.js 场景管理</li>
          <li>GLSL / WebGL — 自定义着色器与实时视觉效果</li>
        </ul>

        <h3 className="about-subtitle">Inspirations</h3>
        <p>VIEW 的视觉探索参考了多个优秀的实时 3D 与数字艺术项目：</p>
        <ul className="about-inspirations">
          <li>
            <a href="https://github.com/hahaliu1029/fable5.2demo" target="_blank" rel="noreferrer noopener">
              MOTHLIGHT / Vesper-9
            </a>
            <span>参考其具有叙事感的沉浸式场景表达。</span>
          </li>
          <li>
            <a href="https://github.com/hahaliu1029/fable5.2demo" target="_blank" rel="noreferrer noopener">
              Tidebell
            </a>
            <span>参考其水下光线的通透感与逐通道衰减的处理。</span>
          </li>
          <li>
            <a href="https://github.com/Noniv/abyssal-garden" target="_blank" rel="noreferrer noopener">
              Abyssal Garden
            </a>
            <span>参考其程序化海底生态与实例化海草的层次组织。</span>
          </li>
          <li>
            <a href="https://git.patch.gg/blendi/painted-valley" target="_blank" rel="noreferrer noopener">
              Painted Valley
            </a>
            <span>参考其风格化自然地貌与色彩氛围。</span>
          </li>
          <li>
            <a href="https://github.com/jjcm/petalwake" target="_blank" rel="noreferrer noopener">
              Petalwake
            </a>
            <span>参考其自然主题的视觉设计与交互体验。</span>
          </li>
        </ul>
        <p className="about-note">
          这些作品为项目提供了视觉与技术上的灵感。VIEW 在此基础上进行独立设计与实现，探索属于自己的场景语言。
        </p>

        <p className="about-quote">
          <strong>A playground for graphics, motion and imagination.</strong>
          <br />
          让技术成为构建数字世界的工具。
        </p>
      </section>

      <footer className="footer">VIEW · WebGL 实时渲染</footer>
    </div>
  )
}
