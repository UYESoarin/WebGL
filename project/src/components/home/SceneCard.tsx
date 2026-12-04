import type { CSSProperties } from 'react'
import type { SceneId, SceneMeta } from '../../types/scene'

interface SceneCardProps {
  meta: SceneMeta
  onEnter: (id: SceneId) => void
}

/**
 * 场景卡片：预览图铺满整张卡片，信息以底部渐变压层呈现。
 * 只保留「序号 / 标题 / 进入按钮」，其余说明性文字由场景页承担。
 */
export default function SceneCard({ meta, onEnter }: SceneCardProps) {
  return (
    <article
      className="scene-card"
      style={{ '--scene-accent': meta.accent } as CSSProperties}
      onClick={() => onEnter(meta.id)}
    >
      <img
        className="scene-card-cover"
        src={meta.thumbnail}
        alt={`${meta.title} 预览`}
        loading="lazy"
        decoding="async"
      />
      <span className="scene-card-order" style={{ backgroundColor: meta.accent }}>
        0{meta.order + 1}
      </span>
      <div className="scene-card-shade" />
      <div className="scene-card-overlay">
        <div className="scene-card-heading">
          <h3 className="scene-card-title">{meta.title}</h3>
          <span className="scene-card-subtitle">{meta.subtitle}</span>
        </div>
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
      </div>
    </article>
  )
}
