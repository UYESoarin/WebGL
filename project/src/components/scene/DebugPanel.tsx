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
  bandTop: string
  bandRect: string
  bandStack: string
  layout: string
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

  // 顶部灰带排查：取视口最上方 3px 处的元素，看它是不是 DOM 层
  const band = document.elementFromPoint(window.innerWidth / 2, 3)
  const bandRect = band
    ? (() => {
        const r = band.getBoundingClientRect()
        return `${band.tagName}.${band.className} rect=${r.left.toFixed(0)},${r.top.toFixed(0)},${r.width.toFixed(0)}x${r.height.toFixed(0)} bg=${getComputedStyle(band).backgroundColor}`
      })()
    : 'none'
  const root = document.getElementById('root')
  const layoutOf = (el: Element | null) => {
    if (!el) return 'null'
    const r = el.getBoundingClientRect()
    return `${r.left.toFixed(0)},${r.top.toFixed(0)},${r.width.toFixed(0)}x${r.height.toFixed(0)}`
  }

  return {
    query: window.location.search || '(none)',
    bandTop: band ? `${band.tagName}.${band.className}` : 'none',
    bandStack: document
      .elementsFromPoint(window.innerWidth / 2, 3)
      .map((el) => `${el.tagName}.${String(el.className).split(' ')[0]}`)
      .join(' > '),
    bandRect,
    layout: `dpr=${window.devicePixelRatio} html=${layoutOf(document.documentElement)} body=${layoutOf(document.body)} root=${layoutOf(root)} viewer=${layoutOf(viewer)}`,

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
      <div>band@y3: {info.bandTop}</div>
      <div>band: {info.bandRect}</div>
      <div>stack@y3: {info.bandStack}</div>
      <div>layout: {info.layout}</div>
      <div>canvas: {info.canvas}</div>
      <div>canvas: {info.canvasStyle}</div>
      <div>viewer: {info.viewerStyle}</div>
      <div>metrics: {info.metrics}</div>
      <div>camera: {info.camera}</div>
      <div>webgl: {info.webgl}</div>
    </div>
  )
}
