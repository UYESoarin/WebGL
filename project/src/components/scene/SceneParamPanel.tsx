import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import type {
  SceneParamSchema,
  SceneParamValue,
  SceneParamValues,
} from '../../types/scene'

interface SceneParamPanelProps {
  title: string
  schema: SceneParamSchema[]
  values: SceneParamValues
  onChange: (key: string, value: SceneParamValue) => void
  onReset: () => void
  onClose: () => void
}

function decimalsFor(step: number | undefined): number {
  if (step === undefined) return 0
  if (step >= 1) return 0
  if (step >= 0.1) return 1
  if (step >= 0.01) return 2
  return 3
}

/** 滑条 + 数值输入双向同步；输入框失焦/回车时夹紧并回写 */
function NumberField({
  value,
  min,
  max,
  step,
  onCommit,
  unit,
}: {
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(value.toFixed(decimalsFor(step)))
  const focused = useRef(false)

  useEffect(() => {
    if (!focused.current) setDraft(value.toFixed(decimalsFor(step)))
  }, [value, step])

  const commit = () => {
    const parsed = Number(draft)
    if (Number.isFinite(parsed)) {
      const clamped = Math.min(max, Math.max(min, parsed))
      onCommit(Number(clamped.toFixed(decimalsFor(step))))
      setDraft(clamped.toFixed(decimalsFor(step)))
    } else {
      setDraft(value.toFixed(decimalsFor(step)))
    }
  }

  return (
    <span className="param-number">
      <input
        value={draft}
        inputMode="decimal"
        onFocus={() => {
          focused.current = true
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          focused.current = false
          commit()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur()
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * step
            setDraft(String(Math.min(max, Math.max(min, value + delta))))
          }
        }}
        aria-label="参数数值"
      />
      {unit && <em className="param-unit">{unit}</em>}
    </span>
  )
}

/**
 * 场景参数面板：schema → 控件。只关心「怎么画」，不关心参数含义——
 * 含义、取值范围、调参建议都写在各场景 config.ts 的 description 里。
 */
export default function SceneParamPanel({
  schema,
  values,
  onChange,
  onReset,
  onClose,
}: SceneParamPanelProps) {
  // 面板可拖动：默认停在右下角（CSS 定位），挂载后换算成 left/top 像素坐标，
  // 之后拖动只改这两个值，并夹紧在视口内，避免拖出屏幕。
  const panelRef = useRef<HTMLElement | null>(null)
  const dragRef = useRef<{ offsetX: number; offsetY: number } | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  // 参数说明改为「悬浮在标签上才出现的提示卡片」：
  // 面板自身是 overflow:auto，绝对定位的伪元素会被裁掉，所以用 portal 挂到 body 上。
  const [hint, setHint] = useState<{ text: string; x: number; y: number; up: boolean } | null>(
    null,
  )
  const hideHint = () => setHint(null)
  const showHint = (e: ReactPointerEvent<HTMLElement>, text: string) => {
    const rect = e.currentTarget.getBoundingClientRect()
    // 上方空间不足时（靠近屏幕顶部）改放到标签下方
    const up = rect.top > 96
    setHint({
      text,
      x: rect.left + rect.width / 2,
      y: up ? rect.top - 8 : rect.bottom + 8,
      up,
    })
  }

  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setPos({ x: rect.left, y: rect.top })
  }, [])

  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    // 头部按钮（重置/关闭）不触发拖动
    if ((e.target as HTMLElement).closest('button')) return
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragRef.current = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top }
    setDragging(true)
    hideHint()
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const moveDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    const el = panelRef.current
    if (!drag || !el) return
    const width = el.offsetWidth
    const height = el.offsetHeight
    const x = Math.min(
      Math.max(8, e.clientX - drag.offsetX),
      Math.max(8, window.innerWidth - width - 8),
    )
    const y = Math.min(
      Math.max(8, e.clientY - drag.offsetY),
      Math.max(8, window.innerHeight - height - 8),
    )
    setPos({ x, y })
  }

  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const panelStyle: CSSProperties | undefined = pos
    ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' }
    : undefined

  const headProps = {
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  }
  if (schema.length === 0) {
    return (
      <aside className={`param-panel${dragging ? ' dragging' : ''}`} ref={panelRef} style={panelStyle}>
        <header className="param-panel-head" {...headProps}>
          <span>参数</span>
          <button className="param-panel-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        <p className="param-panel-empty">该场景尚未定义可调参数。</p>
      </aside>
    )
  }

  let lastGroup: string | undefined

  return (
    <aside className={`param-panel${dragging ? ' dragging' : ''}`} ref={panelRef} style={panelStyle}>
      <header className="param-panel-head" {...headProps}>
        <div className="param-panel-title">
          <span>参数</span>
        </div>
        <div className="param-panel-actions">
          <button className="param-panel-reset" onClick={onReset} aria-label="重置参数">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              stroke="none"
              aria-hidden="true"
            >
              <path d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
            </svg>
          </button>
          <button className="param-panel-close-btn" onClick={onClose} aria-label="关闭">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>

      <div className="param-panel-body">
        {schema.map((param) => {
          const group = param.group
          const heading = group && group !== lastGroup ? group : null
          lastGroup = group
          const raw = values[param.key]
          const numeric =
            param.type === 'slider' ? Number(raw ?? param.default) : 0

          return (
            <div key={param.key} className="param-item">
              {heading && <div className="param-group">{heading}</div>}

              {param.type === 'slider' && (
                <div className="param-row">
                  <span
                    className="param-label"
                    onPointerEnter={(e) => param.description && showHint(e, param.description)}
                    onPointerLeave={hideHint}
                  >
                    {param.label}
                  </span>
                  <div className="param-slider-line">
                    <input
                      className="param-slider"
                      type="range"
                      min={param.min ?? 0}
                      max={param.max ?? 1}
                      step={param.step ?? 0.01}
                      value={numeric}
                      onChange={(e) => onChange(param.key, Number(e.target.value))}
                      aria-label={param.label}
                    />
                    <NumberField
                      value={numeric}
                      min={param.min ?? 0}
                      max={param.max ?? 1}
                      step={param.step ?? 0.01}
                      unit={param.unit}
                      onCommit={(v) => onChange(param.key, v)}
                    />
                  </div>
                </div>
              )}

              {param.type === 'toggle' && (
                <div className="param-row">
                  <span
                    className="param-label"
                    onPointerEnter={(e) => param.description && showHint(e, param.description)}
                    onPointerLeave={hideHint}
                  >
                    {param.label}
                  </span>
                  <button
                    className={`param-switch${Boolean(raw ?? param.default) ? ' on' : ''}`}
                    onClick={() => onChange(param.key, !Boolean(raw ?? param.default))}
                    aria-pressed={Boolean(raw ?? param.default)}
                  >
                    <span className="param-switch-knob" />
                  </button>
                </div>
              )}

              {param.type === 'select' && (
                <div className="param-row">
                  <span
                    className="param-label"
                    onPointerEnter={(e) => param.description && showHint(e, param.description)}
                    onPointerLeave={hideHint}
                  >
                    {param.label}
                  </span>
                  <select
                    className="param-select"
                    value={String(raw ?? param.default)}
                    onChange={(e) => onChange(param.key, e.target.value)}
                  >
                    {(param.options ?? []).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            </div>
          )
        })}
      </div>


      {hint &&
        createPortal(
          <div
            className="tip-card"
            style={{
              left: hint.x,
              top: hint.y,
              transform: hint.up ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            }}
          >
            {hint.text}
          </div>,
          document.body,
        )}
    </aside>
  )
}
