# 项目接手说明

本文给后续 AI 或开发维护者使用，避免重新摸路。

## 当前主线

当前交付主线是 `web版生成器`。除非用户明确要求，优先在这里工作：

- 前端：`web版生成器/web-app`
- Python 业务脚本：`web版生成器/core/scripts`
- 模板：`web版生成器/templates`
- 部门映射：`web版生成器/core/config/entity_mapping.yaml`
- 文档：`web版生成器/docs`

`workbuddy code` 仅作为历史参考，不要把它当成当前项目继续开发，也不要让生产流程回退读取旧配置。

## 关键流程

1. 首页收集文件和期间。
2. 第一阶段页面调用 `/api/dept-monthly` 生成当月部门明细表。
3. 第一阶段生成后，页面必须显示收入、U8、人工成本摘要。文件成功但摘要缺失属于需要处理的问题。
4. 第二阶段页面调用 `/api/dept-by-month` 生成累计汇总表，再调用 `/api/accumulated-settlement` 或管理看板相关接口生成后续结果。
5. 历史记录写入 `web版生成器/历史记录`；离线包运行时写入交付包根目录的 `历史记录`。

## 不要踩的坑

1. 不要只验证 Excel 下载成功，还要看页面摘要是否回填。
2. 第一阶段摘要有正式生成摘要和预览探针兜底两条链路，改 `stage-one/page.tsx` 时不要绕开兜底。
3. `entity_mapping.yaml` 是正式映射源；`entity_mapping.example.yaml` 只是样例。
4. 打包脚本会复制 Python runtime，压缩前要清理 `__pycache__`、`.pyc`、`.pyo`，否则 Windows 压缩可能失败。
5. `历史记录` 和 `交付版` 是本机产物，默认不要提交。
6. UI 主要服务电脑端；除管理看板的显式手机预览外，窄屏时保持桌面结构，避免控件换行挤压。

## 常用命令

```powershell
cd web版生成器\web-app
npm run build
```

```powershell
.\生成离线交付包.cmd
```

## 文档维护要求

项目能力、打包方式、历史记录结构、规则中心或排障结论有变化时，同步更新：

- `README.md`
- `web版生成器/README.md`
- `web版生成器/docs/开发维护手册.md`
- `web版生成器/docs/离线交付与打包.md`
- `web版生成器/docs/故障排查.md`
- 必要时更新 `web版生成器/docs/规则盘点-单一规则源准备.md`
