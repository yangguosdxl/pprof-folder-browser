package main

// appVersion 是人类可读的递增版本号（主.次.修订），每次改动对外行为或 API 时手工递增。
// build-run.sh 会从本行解析源码版本，并与编译产物、运行中实例的版本逐一比对，
// 因此格式必须保持为 `const appVersion = "x.y.z"`。
//
// 版本历史：
//
//	1.2.4  刷新页面时恢复上次页签筛选当前值
//	1.2.3  修复筛选栏收起后因 display:grid 覆盖 hidden 而未隐藏的问题
//	1.2.2  筛选栏支持收起和展开，并记住本地状态
//	1.2.1  开关类任务参数固定提供两个选项，强制低内存模式标签使用“开/关”，不显示执行 AI 分析筛选
//	1.2.0  页签筛选支持全部分析任务参数与分析服务任务预设，并读取任务参数清单字段
//	1.1.1  下线 UnityObjects v3 专用分组及驻留指标覆盖，使用 profile 自身的栈和默认指标
//	1.1.0  新增 PUT /api/tabs 幂等登记（registrationKey）、GET /api/version、--version
//	1.0.0  初始版本（仓库标签 1.0）
const appVersion = "1.2.4"
