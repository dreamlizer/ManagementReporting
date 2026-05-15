# web版生成器

`web版生成器` 是盛拓传媒管理报表生成引擎的当前主项目。它把 Excel 处理流程包装成本机浏览器界面：用户拖入文件，系统在本机生成部门明细、累计汇总、管理报告、管理看板、预算底稿和滚动预测。

## 使用对象

- 业务用户：使用离线包，不需要看源码。
- 维护人员：负责打包、排障、调整模板或映射。
- 开发人员：负责修改前端交互、Python 口径、历史记录和交付脚本。

## 能力范围

### 第一阶段：当月部门明细

输入：

1. 发布额成本明细
2. U8 运营费用
3. 法人表（扣个税版）

输出：

- 当月部门决算/部门明细 Excel
- 页面收入与成本摘要
- U8 运营费用核对摘要
- 人工成本核对摘要
- 法人表人数按部门写入 Row65-67
- 第一阶段历史记录

### 第二阶段：累计汇总和管理报告

输入：

- 已生成的 1-12 月部门决算文件，可一次拖入多个文件。

输出：

- 当年累计汇总表
- 管理报告
- 第二阶段历史记录

### 管理看板

输入：

- 第二阶段累计结果。

输出：

- 浏览器内管理看板
- 电脑预览和手机长图预览
- 当前预览另存为 JPG 图片
- 可从历史记录再次打开的看板数据

### 第三阶段：预算编制和滚动预测

预算编制输入：

1. 泡泡网发布额预算
2. IT168 发布额预算
3. ITPUB 发布额预算
4. 人力成本预测

预算编制输出：

- 年度一级预算明细
- 二级客户成本率明细
- 预算草稿和定稿历史

滚动预测输入：

- 已生成的部门决算文件历史或本地月份文件
- 一版定稿预算

滚动预测输出：

- 已决算月份锁定、剩余月份按定稿预算结构重分配的全年滚动预测表
- HTML 表格形式的 `.xls` 导出

## 本地开发

推荐入口：

```powershell
.\start-dev.ps1
```

手动入口：

```powershell
cd web-app
npm install
npm run dev
```

构建检查：

```powershell
cd web-app
npm run build
```

关键回归检查：

```powershell
cd web-app
npm run test:stage-one
npm run test:payroll-summary
npm run test:templates
```

## 离线交付

在仓库根目录运行：

```powershell
.\生成离线交付包.cmd
```

最终交付文件位于：

```text
交付版\最终交付-只发这个\盛拓传媒管理报表生成引擎-离线交付版.zip
```

不要把中间时间戳目录当成交付物。

## 关键目录

| 路径 | 说明 |
| --- | --- |
| `web-app/src/app` | 页面、API 路由、公共组件和前端工具。 |
| `web-app/src/app/api` | Next.js 后端接口，负责接收上传、调用 Python、返回 Excel 和摘要。 |
| `core/scripts` | Python Excel 处理脚本。 |
| `core/scripts/rule_constants.py` | 模板坐标、部门列、Payroll/U8 等共享常量。 |
| `core/scripts/revenue_structure.py` | 收入取数、成本分摊和收入摘要规则。 |
| `core/scripts/u8_rules.py` | U8 部门编码、父子列去重和映射配置读取。 |
| `core/scripts/demo_mapping.py` | 制造业演示案例名称别名和展示名映射。 |
| `core/scripts/budget_preview_from_files.py` | 预算来源文件读取、预算明细摘要生成。 |
| `core/config/entity_mapping.yaml` | 正式部门映射配置。 |
| `templates` | Excel 模板和科目对应表。 |
| `历史记录` | 本机生成记录，开发机和客户机各自保存。 |
| `docs` | 使用、维护、交付和排障文档。 |

## 继续阅读

- `docs/用户使用说明.md`
- `docs/开发维护手册.md`
- `docs/离线交付与打包.md`
- `docs/故障排查.md`
- `docs/规则盘点-单一规则源准备.md`
- `docs/恢复交接记录-2026-05-14.md`
