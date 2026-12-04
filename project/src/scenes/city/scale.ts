/**
 * 城市作者尺度的「纯数据」出口。
 *
 * 拆出来的原因：`sceneRegistry` 是首屏静态依赖，它 import 各场景 config，
 * 而 config 只需要 CITY_HALF 一个数字。原来这个数字和建几何的函数一起放在
 * `roadPlan.ts`（里面 import three），结果首页被迫下载整个 three 生态。
 * 这里只放常量，roadPlan 与 config 都从这里取，首屏就不再耦合渲染库。
 */
export const CITY_HALF = 20
