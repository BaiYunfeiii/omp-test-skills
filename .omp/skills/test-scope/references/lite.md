# 轻量 B · 大批引用的本地对账

用本 Skill 目录的 [scope.mjs](../scripts/scope.mjs)，仅依赖 Node.js 标准库。以下 `$tool` 为脚本路径，工作目录和输入文件按用户指定位置解析。目录里可能有代码路径、符号与业务资料，只在本地保存，交接给其他人时先脱敏。

## 直接使用 OMP 内置 LSP 和 Eval

用会话已有的 `lsp` 与 `eval`。先读需求和源文件，确定要查的声明、实际访问器和输出目录。用 `lsp` 的 `status` 核对服务器，`configured, not started` 可由首次查询启动。无服务、工具受限或未授权写入时只给已有证据，说明缺口。OMP 19.7.1 的通用 `request` 属写级操作，遵守会话权限。

**一次采集。** 每次调用 `eval` 均传 `language: "js"` 和 `code`，冷启动可设 timeout 180 秒。将下例中的示意路径和坐标换成实际值。从 OMP 注入的 Skill directory 找到 [scripts/omp.mjs](../scripts/omp.mjs)，Windows 用正斜线绝对路径。调用时把 `args => tool.lsp(args)` 原样传给适配器。它会预热、查询不含声明的原始位置、校验并调用 `collect`，只返回摘要。不会打印全量回包。

```js
const {pathToFileURL} = await import('node:url')
const scope = await import(pathToFileURL('替换成技能目录/scripts/omp.mjs').href)
const dir = '替换成已获准的新目录'
const result = await scope.capture(args => tool.lsp(args), {
  dir, rev:'替换为实际版本', targets:[
    {file:'src/Item.java', line:9, symbol:'getUnits', name:'getter'},
    {file:'src/Item.java', line:5, symbol:'units', name:'field'}
  ]
})
console.log(JSON.stringify(result))
```

文件为项目相对路径。`line` 与可选的 `column` 均从 1 开始，输入真实源码行，目标为单个标识符。同一行多次出现要指定列。原始 LSP 按 UTF-16 零基坐标收集。新增查询可在参数中给 `base` 指定同版本旧目录，`dir` 仍用新目录。不要复用已收齐的查询名。响应格式错误、空值、调用失败不得标为零引用。索引未就绪、计数不符或零命中会有限重试，仍不确定的保留在 `partial`。在索引就绪时两次查到仅声明、原始数组为空，记在 `empty`。没有静态引用的外部接收点仍可能参与运行，单列反查项。

**查阅与判断。** 后续 Eval 沿用变量。`scope.list` 返回 `{page,next,total,...}`，成员在 **.page**，`limit` 范围 **1–200**。`byFile:true` 看分布，`unassigned:true` 查未归属。用下例在 Eval 内翻页，只输出必要位置。按源码判断组内例外，不能把位置编号当作方法编号。

```js
const refs = []
for (let offset = 0; offset !== null;) {
  const {page,next} = scope.list(dir,{offset,limit:200})
  refs.push(...page)
  offset = next
}
console.log(refs.length, refs.slice(0,2).map(r => [r.id,r.uri,r.range.start.line+1]))
```

**分批登记。** 先按下方格式写少量已确认的调查项，再写合并项，目标须已保存或在同一批。长清单用多个短 Eval，避免一次输出截断。用已核实的成员生成编号数组，例如 `refs.filter(判定函数).map(r=>r.id)`，传给 `scope.record` 的 `refs` 可直接为数字数组，落盘自动压缩成区间。不要手抄长列表。无引用的缺口也要写 `source`、`evidence` 和 `next`。

调用始终保留 `scope.` 前缀，按 id 新增或替换整项，未提供的原项保留。冲突时 `saved:false` 表示本批没有写入，修正后重交该批。最后从磁盘读取 `scope.audit`，按原样报告 `state`。待续查不能写成通过。不要修改脚本或快照来消除错误。

```js
const saved = scope.record(dir,items)
console.log(saved)
if (saved.saved) console.log(scope.audit(dir))
```

不能把 `partial` 人工改称查询完成。`empty` 只证明本轮静态查询无直接命中，不能据此断言存在仓外调用或没有运行时调用。同名消息只是一条候选线索。区分发送次数、消费去重和最终落地三个结果，联调终点应选需求要求的实际业务记录。

以下命令行途径仅供已有回包或手工复核使用。Eval 采集成功后不要再次 collect。

## 导入一次，按需读取

用户允许保存时，给每个版本选择一个新目录。用能标明仓库、提交和本地变动的版本号。示例命令二选一。

```powershell
node $tool collect refs.json run-01 --rev sales@v2 --label OrderLine.getQuantity --complete
node $tool collect observations.json run-01 --rev sales@v2 --keys getter,field --complete
```

- `--label` 读取一条查询的 LSP `Location[]` 或含 `result` 数组的响应。`--keys` 从同一个 JSON 对象按指定顺序提取多个位置数组。输入必须来自相同版本、相同位置编码。不要用显示摘要猜 URI 和列号，位置不明的部分按普通清单保留。声明位置需在查询时排除或在调查中单列。
- 默认按未收齐登记。只有确认输入覆盖这次查询的全部结果、索引就绪且没有丢页时才给 `--complete`。它作用于本次导入的全部查询，完整度不同就分次导入。它是操作者的声明，不能证明所有依赖已被发现。空数组不等于业务无风险。`null`、查询错误、非法位置不能当作零命中。
- `snapshot.json` 保留选中的原始位置数组、来源和批次。`work.json` 是调查清单。位置按首次出现从 1 编号，相同 URI 和完整起止坐标只编一个号，保留所有查询来源。仅同一份快照及其续接版本共用编号，不可跨快照套用行号。

```powershell
node $tool list run-01 --by-file
node $tool list run-01 --offset 0 --limit 10
node $tool list run-01 --unassigned
```

先看文件分布，再按页取成员。按文件分组只方便导航。逐项检查时参考 `via` 和 `owners`。`range` 为原始零基 LSP 位置。`offset` 为过滤后跳过的行数，按 `next` 翻页，返回 null 即结束。更新清单后重新从 0 查未分配项。

## 只编辑 work.json 的 items

按[调查清单](worklist.md)保留证据和决定，别改 `rev`、`snapshot` 或原始快照。下面是示意数组，不能把示例编号直接套入另一份输入。

```json
[
  {"id":"I1","refs":"1-3,5","risk":"S1","status":"已查","decision":"补测","evidence":"OrderMapper.copy 的字段转换，需核对写入值"},
  {"id":"I2","refs":"4","risk":"S1","status":"并入","into":"I1","evidence":"与 I1 共用 copy，核实无独立写入"},
  {"id":"I3","refs":"","source":"I1 → 发运事件","risk":"S2","status":"暂缓","evidence":"只有订阅登记","next":"取得接收端最终记录"},
  {"id":"I4","refs":"6","risk":"S3","status":"已查","decision":"排除","evidence":"另一业务对象的同名属性，无交接","next":"若改用同一写入链路则重查"}
]
```

- 每个引用恰好一个主归属，可在 `risk` 中列出多个风险编号。无直接引用的业务问题用空 `refs` 和 `source` 登记，不计入位置总数。
- 进度用「待查、在查、已查、并入、暂缓」。除待查外均填 `evidence`。在查、待查、暂缓须填 `next`。只有已查填写 `decision`，取「补测、复用、合并、排除、待核实」。排除须填重开条件，待核实填补证动作，都写入 `next`。并入或合并用 `into` 指向保留项。
- 分组验证要写清对每个成员保留的观察，不能只查公共输入。需求中的独立输出即使没看到实现错误，也要保留验证层和取证点。没有证据表明各输出存在调用关系时分别验证。

## 对账与续查

```powershell
node $tool audit run-01
node $tool collect more.json run-02 --base run-01 --rev sales@v2 --label Receiver.accept --complete
node $tool audit run-02
```

同一版本补充其他查询时用新标签。补上次未收齐的查询时沿用同一标签，最后一批才给 `--complete`。旧编号和判断一并复制，新位置追加，原目录不改。程序无法验证本次文件是否真的来自同一构建，也不自动重开业务决定。新证据可能推翻旧结论，按原编号复核。版本变更就重新采集，手动确认仍能沿用的证据。

退出码 1 表示输入错误或结构冲突，2 表示有未登记、未查完、资料缺失或没有引用，0 仅表示清单结构核对通过。遇到冲突先定位原编号和依据。不能为了退出码把待查改成已查。复核时始终挑战最重要的排除与合并，并在业务报告中另列仍需补测的结果。
