# 文档索引

本目录只放**可长期复用**的内容：设计、验收、资源和参考拆解。
按时间追加的过程台账单独放一份（`STATUS.md`），其余都是「结论型」文档。

```
docs/
├─ README.md            ← 本文件：分类索引
├─ ARCHITECTURE.md      ← 架构与效果实现索引（读代码前先看这个）
├─ ACCEPTANCE.md        ← 验收清单与回退点
├─ STATUS.md            ← 过程台账（按时间追加，含历史事故与决策）
├─ RESOURCES.md         ← 资源归属、待采购清单、导入步骤
├─ ASSET_PIPELINE.md    ← 外部资产接入流程与红线
├─ assets/              ← 资产登记（占位件 ↔ 正式资产的替换点）
├─ design/              ← 阶段性设计文档（原始策划包，已从 init/ 迁入）
│  ├─ plan.md               ← 总体设计（四场景/展台/参数/技术路线）
│  ├─ README_策划包.md       ← 策划包原说明
│  ├─ instruction/          ← 08 篇分阶段实施指令（骨架/水下/自然/城市/黑洞/整合/规范）
│  ├─ refactor/             ← V2.2 艺术指导方案与原始项目评审材料
│  └─ templates/            ← 进度/测试报告模板
└─ refs/
   ├─ mothlight.md          ← 参考项目一：霓虹城市（立面/地面/雨/后处理）
   ├─ painted-valley.md     ← 参考项目二：风格化自然（树/草/石/笔触/后期）
   ├─ r3-references.md      ← R3 阶段的参考拆解与移植排期
   ├─ r3/*.jpg              ← 四张目标参照图（海洋/自然/城市）
   └─ plan/city-plan.*      ← 城市路网的规划图（脚本生成的 SVG/JSON/PNG）
```

## 想了解什么 → 看哪份

| 我想…… | 看这个 |
| --- | --- |
| 快速跑起来、知道四个场景是什么 | 根目录 `README.md` |
| 某个画面效果是怎么实现的 | `ARCHITECTURE.md` 第 8 节（效果 → 文件 → 符号名） |
| 为什么代码这样分层、路由/状态机怎么走 | `ARCHITECTURE.md` 第 2–5 节 |
| 过去踩过哪些坑（黑屏、白屏、GLSL、性能） | `ARCHITECTURE.md` 历史事故表 + `STATUS.md` |
| 交付前要检查什么 | `ACCEPTANCE.md` |
| 想换成真实模型资产 | `RESOURCES.md` → `ASSET_PIPELINE.md` → `assets/` |
| 某个效果「为什么这么做」的推导 | `refs/` 下对应的参考拆解文档 |
| 项目最初的选题与总体设计 | `design/plan.md` |
| 每个阶段的实施路线与验收口径 | `design/instruction/` |

## 约定

1. **过程写 `STATUS.md`，结论写进对应文档**：同一个知识点不要在两处各写一半。
2. 新增效果时，同步在 `ARCHITECTURE.md` 第 8 节补一行「效果 / 原理一句话 / 代码位置」，否则视为未完成。
3. 参考项目拆解放在 `refs/`，只保留「可迁移结论」，不要贴源仓库代码。
4. 历史文档删除后，在 `STATUS.md` 对应行标注「已并入 XXX」，避免读者顺着旧链接找东西。
