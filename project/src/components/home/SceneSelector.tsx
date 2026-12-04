import { useCallback, useEffect, useState } from 'react'
import { sceneList, sceneRegistry } from '../../app/sceneRegistry'
import type { SceneId } from '../../types/scene'
import { useSceneController } from '../../app/sceneController'
import SceneCard from './SceneCard'

export default function SceneSelector() {
  const enterScene = useSceneController((s) => s.enterScene)
  const [index, setIndex] = useState(0)
  const total = sceneList.length
  const current = sceneList[index]

  const prev = () => setIndex((i) => (i - 1 + total) % total)
  const next = () => setIndex((i) => (i + 1) % total)

  // 悬停/聚焦时预取场景分包：真正进入时只剩 hydrate，省掉 1–2 秒的下载等待
  const prefetch = useCallback((id: SceneId) => {
    void sceneRegistry[id].load().catch(() => {
      /* 预取失败不打扰用户，进入时还会再加载一次 */
    })
  }, [])

  // 键盘：←/→ 切换场景，Enter 进入当前场景
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        prev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        next()
      } else if (e.key === 'Enter') {
        enterScene(current.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [current.id, enterScene, total])

  return (
    <section id="explore" className="scene-selector">
      <div className="section-heading">
        <h2>选择你的场景</h2>
        <p>四个主题站点，一次实时渲染之旅</p>
      </div>

      <div
        className="scene-track"
        onClick={() => enterScene(current.id)}
        onPointerEnter={() => prefetch(current.id)}
      >
        <button
          className="track-arrow"
          onClick={(e) => {
            e.stopPropagation()
            prev()
          }}
          aria-label="上一个场景"
        >
          ‹
        </button>
        <SceneCard meta={current} onEnter={(id) => enterScene(id)} />
        <button
          className="track-arrow"
          onClick={(e) => {
            e.stopPropagation()
            next()
          }}
          aria-label="下一个场景"
        >
          ›
        </button>
      </div>

      <div className="scene-route-bar">
        <div className="scene-route" role="tablist">
          {sceneList.map((s, i) => (
            <button
              key={s.id}
              className={`route-dot${i === index ? ' active' : ''}`}
              style={i === index ? { backgroundColor: s.accent } : undefined}
              onClick={() => setIndex(i)}
              aria-label={`第 ${i + 1} 站：${s.title}`}
              aria-selected={i === index}
              role="tab"
            />
          ))}
        </div>
      </div>
    </section>
  )
}
