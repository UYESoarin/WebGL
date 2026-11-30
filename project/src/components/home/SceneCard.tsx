import type { CSSProperties } from 'react'
import type { SceneId, SceneMeta } from '../../types/scene'

interface SceneCardProps {
  meta: SceneMeta
  onEnter: (id: SceneId) => void
}

export default function SceneCard({ meta, onEnter }: SceneCardProps) {
  return (
    <article className="scene-card" style={{ '--scene-accent': meta.accent } as CSSProperties}>
      <div className="scene-card-thumb">
        <img src={meta.thumbnail} alt={`${meta.title} 缩略图`} />
        <span className="scene-card-order" style={{ backgroundColor: meta.accent }}>
          0{meta.order + 1}
        </span>
        <div className="scene-card-tags">
          {meta.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="scene-tag">
              {tag}
            </span>
          ))}
        </div>
      </div>
      <div className="scene-card-body">
        <div className="scene-card-heading">
          <h3 className="scene-card-title">{meta.title}</h3>
          <span className="scene-card-subtitle">{meta.subtitle}</span>
        </div>
        <p className="scene-card-desc">{meta.description}</p>
        <div className="scene-card-foot">
          <button
            className="scene-card-enter"
            style={{ borderColor: meta.accent, color: meta.accent }}
            onClick={(e) => {
              e.stopPropagation()
              onEnter(meta.id)
            }}
          >
            进入场景 →
          </button>
          <span className="scene-card-hint">点击卡片或按 ↵ 进入</span>
        </div>
      </div>
    </article>
  )
}
