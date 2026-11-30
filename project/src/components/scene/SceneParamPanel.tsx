import { useEffect, useRef, useState } from 'react'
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
  title,
  schema,
  values,
  onChange,
  onReset,
  onClose,
}: SceneParamPanelProps) {
  if (schema.length === 0) {
    return (
      <aside className="param-panel">
        <header className="param-panel-head">
          <span>{title} · 参数</span>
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
    <aside className="param-panel">
      <header className="param-panel-head">
        <div className="param-panel-title">
          <span>{title}</span>
          <em>参数</em>
        </div>
        <div className="param-panel-actions">
          <button onClick={onReset}>重置</button>
          <button onClick={onClose} aria-label="关闭">
            ×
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
                  <span className="param-label" title={param.description}>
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
                  <span className="param-label">{param.label}</span>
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
                  <span className="param-label">{param.label}</span>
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

              {param.description && <p className="param-desc">{param.description}</p>}
            </div>
          )
        })}
      </div>

      <footer className="param-panel-foot">
        <span>D 关闭 · R 重置视角</span>
      </footer>
    </aside>
  )
}
