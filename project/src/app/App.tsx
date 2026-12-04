import { Suspense, lazy } from 'react'
import { useSceneController } from './sceneController'
import { useSceneRouter } from './useSceneRouter'
import HomePage from '../components/home/HomePage'
import LoadingScreen from '../components/scene/LoadingScreen'
import RuntimeErrorOverlay from '../components/RuntimeErrorOverlay'

/**
 * 场景视口是唯一会拖入 three / R3F / postprocessing 的入口。
 * 首页不需要它，所以按路由懒加载：首屏只下载 React + 首页样式，
 * 点进场景时才去取渲染器分包（配合 SceneSelector 的悬停预取）。
 */
const SceneView = lazy(() => import('./SceneView'))

/**
 * 顶层视图切换：
 * - sceneId === null → 首页（Landing / 场景选择）
 * - sceneId 有值 → 场景视口（唯一共享 Canvas + HUD）
 */
export default function App() {
  const sceneId = useSceneController((s) => s.sceneId)

  // 场景状态机与浏览器 URL 双向同步：进入场景改地址栏、前进/后退可导航
  useSceneRouter()

  return (
    <>
      {sceneId === null ? (
        <HomePage />
      ) : (
        <Suspense fallback={<LoadingScreen label="正在加载渲染器…" />}>
          <SceneView />
        </Suspense>
      )}
      <RuntimeErrorOverlay />
    </>
  )
}
