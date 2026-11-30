/** 相机视角：位置 + 观察目标（都用数组，方便从 config 直接传） */
export interface CameraView {
  position: [number, number, number]
  target: [number, number, number]
}

/** DOM 层可调用的相机控制接口（由 Canvas 内的 CameraController 注册） */
export interface CameraHandle {
  /** 平滑回到当前场景的默认机位 */
  reset: () => void
  /** 平滑移动到指定视角（后续机位 A/B/C 预设用） */
  setView: (view: CameraView) => void
}

/**
 * 桥接引用：让 DOM 层（HUD 按钮 / 键盘 R 键）能触达 Canvas 内的相机控制。
 * 用普通对象而非 React state，避免每次引用变化触发重渲染。
 */
export const cameraHandle: { current: CameraHandle | null } = { current: null }

/** 重置视角（HUD「重置视角」按钮与键盘 R） */
export function resetCamera(): void {
  cameraHandle.current?.reset()
}

/** 切换到指定机位 */
export function setCameraView(view: CameraView): void {
  cameraHandle.current?.setView(view)
}
