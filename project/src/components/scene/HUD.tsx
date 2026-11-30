import { useEffect, useState } from 'react'
import { sceneRegistry, sceneList } from '../../app/sceneRegistry'
import { useSceneController } from '../../app/sceneController'
import { resetCamera } from '../../engine/camera'
import SceneParamPanel from './SceneParamPanel'
import type { Quality } from '../../types/scene'

const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high']
const QUALITY_LABEL: Record<Quality, string> = {
  low: '低',
  medium: '中',
  high: '高',
}

export default function HUD() {
  const sceneId = useSceneController((s) => s.sceneId)
  const enterScene = useSceneController((s) => s.enterScene)
  const exitToSelector = useSceneController((s) => s.exitToSelector)
  const debugEnabled = useSceneController((s) => s.debugEnabled)
  const setDebugEnabled = useSceneController((s) => s.setDebugEnabled)
  const params = useSceneController((s) => s.params)
  const setParam = useSceneController((s) => s.setParam)
  const resetParams = useSceneController((s) => s.resetParams)
  const metrics = useSceneController((s) => s.metrics)
  const quality = useSceneController((s) => s.quality)
  const setQuality = useSceneController((s) => s.setQuality)
  const [switcherOpen, setSwitcherOpen] = useState(false)

  const meta = sceneId ? sceneRegistry[sceneId] : null

  // 键盘：R 重置视角、D 开关参数面板（输入焦点在表单时不触发）
  useEffect(() => {
    if (!meta) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? ''
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      const key = e.key.toLowerCase()
      if (key === 'r') resetCamera()
      if (key === 'd') setDebugEnabled(!useSceneController.getState().debugEnabled)
      // Q：低 → 中 → 高 循环切换画质档（DPR、粒子密度、步数、泛光都跟着变）
      if (key === 'q') {
        const state = useSceneController.getState()
        const next =
          QUALITY_ORDER[(QUALITY_ORDER.indexOf(state.quality) + 1) % QUALITY_ORDER.length]
        state.setQuality(next)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [meta, setDebugEnabled])

  if (!sceneId || !meta) return null

  return (
    <div className="hud">
      <div className="hud-top">
        <button className="hud-btn" onClick={exitToSelector}>
          ← 返回
        </button>
        <div className="hud-title">
          <span className="hud-title-main">{meta.title}</span>
          <span className="hud-title-sub">{meta.subtitle}</span>
        </div>
        <div className="hud-top-right">
          <div className="hud-quality" role="group" aria-label="画质档（Q 切换）">
            {QUALITY_ORDER.map((q) => (
              <button
                key={q}
                className={`hud-quality-item${q === quality ? ' active' : ''}`}
                onClick={() => setQuality(q)}
                title={`画质：${QUALITY_LABEL[q]}（影响 DPR/粒子/步数/泛光）`}
              >
                {QUALITY_LABEL[q]}
              </button>
            ))}
          </div>
          <button
            className="hud-btn"
            onClick={() => setSwitcherOpen((v) => !v)}
          >
            切换场景
          </button>
          <button className="hud-btn" onClick={() => resetCamera()}>
            重置视角 (R)
          </button>
          <button
            className={`hud-btn${debugEnabled ? ' active' : ''}`}
            onClick={() => setDebugEnabled(!debugEnabled)}
          >
            参数 (D)
          </button>
        </div>
      </div>

      {switcherOpen && (
        <div className="hud-switcher">
          {sceneList.map((s) => (
            <button
              key={s.id}
              className={`hud-switcher-item${s.id === sceneId ? ' active' : ''}`}
              onClick={() => {
                enterScene(s.id)
                setSwitcherOpen(false)
              }}
            >
              {s.title}
            </button>
          ))}
        </div>
      )}

      {metrics && (
        <div className="hud-perf" title="性能采样（约 2Hz）">
          <span>{metrics.fps} FPS</span>
          <span>DRAW {metrics.drawCalls}</span>
          <span>TRI {Math.round(metrics.triangles / 1000)}k</span>
        </div>
      )}

      <div className="hud-hint">
        <span>左键拖动：旋转</span>
        <span>中键/右键拖动：平移</span>
        <span>滚轮：缩放</span>
        <span>R：重置视角</span>
        <span>D：参数面板</span>
        <span>Q：画质档</span>
      </div>

      {debugEnabled && (
        <SceneParamPanel
          title={meta.title}
          schema={meta.params}
          values={params}
          onChange={setParam}
          onReset={resetParams}
          onClose={() => setDebugEnabled(false)}
        />
      )}
    </div>
  )
}
