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

  // 点击面板外部区域或按 Esc 收起场景下拉
  useEffect(() => {
    if (!switcherOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.hud-title-wrap')) return
      setSwitcherOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitcherOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [switcherOpen])

  if (!sceneId || !meta) return null

  return (
    <div className="hud">
      <div className="hud-top">
        {/* 左：返回（仅图标） + 重置视角 */}
        <div className="hud-left">
          <button
            className="hud-btn hud-btn-icon"
            onClick={exitToSelector}
            aria-label="返回场景列表"
            title="返回场景列表"
          >
            ←
          </button>
          <button className="hud-btn" onClick={() => resetCamera()} title="回到初始机位（R）">
            重置视角
          </button>
        </div>

        {/* 中：场景标题即切换入口（下拉菜单） */}
        <div className="hud-title-wrap">
          <button
            className={`hud-title${switcherOpen ? ' open' : ''}`}
            onClick={() => setSwitcherOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={switcherOpen}
            title="切换场景"
          >
            <span className="hud-title-main">{meta.title}</span>
            <span className="hud-title-sub">{meta.subtitle}</span>
            <span className="hud-title-caret" aria-hidden="true">▾</span>
          </button>

          {switcherOpen && (
            <div className="hud-scene-menu" role="menu">
              {sceneList.map((s) => (
                <button
                  key={s.id}
                  role="menuitem"
                  className={`hud-scene-item${s.id === sceneId ? ' active' : ''}`}
                  onClick={() => {
                    enterScene(s.id)
                    setSwitcherOpen(false)
                  }}
                >
                  <span className="hud-scene-index">
                    {String(s.order).padStart(2, '0')}
                  </span>
                  <span className="hud-scene-name">{s.title}</span>
                  <span className="hud-scene-sub">{s.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 右：画质分级 + 参数面板 */}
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
            className={`hud-btn${debugEnabled ? ' active' : ''}`}
            onClick={() => setDebugEnabled(!debugEnabled)}
          >
            参数 (D)
          </button>
        </div>
      </div>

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
