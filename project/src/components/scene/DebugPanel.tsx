import { useEffect, useState } from 'react'

interface DebugInfo {
  query: string
  topElement: string
  canvas: string
  canvasStyle: string
  viewerStyle: string
  metrics: string
  camera: string
  webgl: string
}

declare global {
  interface Window {
    __viewMetrics?: { fps: number; drawCalls: number; triangles: number }
    __viewCamera?: { position: [number, number, number]; target: [number, number, number] }
  }
}

function collect(): DebugInfo {
  const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
  const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')
  const viewer = document.querySelector<HTMLElement>('.scene-view')

  let webgl = 'no-canvas'
  if (canvas) {
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    webgl = gl
      ? `ok lost=${String(gl.isContextLost())} ver=${String(gl.getParameter(gl.VERSION))}`
      : 'context-null'
  }

  const m = window.__viewMetrics
  const cam = window.__viewCamera

  return {
    query: window.location.search || '(none)',
    topElement: center ? `${center.tagName}.${center.className}` : 'none',
    canvas: canvas ? `${canvas.width}×${canvas.height} css ${canvas.clientWidth}×${canvas.clientHeight}` : 'none',
    canvasStyle: canvas
      ? `bg=${getComputedStyle(canvas).backgroundColor} opacity=${getComputedStyle(canvas).opacity}`
      : '-',
    viewerStyle: viewer
      ? `bg=${getComputedStyle(viewer).backgroundColor} opacity=${getComputedStyle(viewer).opacity}`
      : '-',
    metrics: m ? `fps=${m.fps} calls=${m.drawCalls} tris=${m.triangles}` : 'none',
    camera: cam
      ? `pos=[${cam.position.map((v) => v.toFixed(1)).join(',')}] target=[${cam.target.map((v) => v.toFixed(1)).join(',')}]`
      : 'none',
    webgl,
  }
}

/**
 * 临时排查面板（仅 `?debug=1` 时挂载）。
 *
 * 目的：在无法开浏览器的环境下，用一张截图区分「白色是 DOM 覆盖层」还是
 * 「WebGL 画出来的」——`topElement` 若返回 div 就是覆盖层；`calls=0` 说明
 * 场景没有画任何东西；`webgl context-null` 说明上下文没建立。
 */
export default function DebugPanel() {
  const [info, setInfo] = useState<DebugInfo>(() => collect())

  useEffect(() => {
    const timer = window.setInterval(() => setInfo(collect()), 500)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="scene-debug-panel">
      <div>query: {info.query}</div>
      <div>top: {info.topElement}</div>
      <div>canvas: {info.canvas}</div>
      <div>canvas: {info.canvasStyle}</div>
      <div>viewer: {info.viewerStyle}</div>
      <div>metrics: {info.metrics}</div>
      <div>camera: {info.camera}</div>
      <div>webgl: {info.webgl}</div>
    </div>
  )
}
