#requires -Version 7.0
<#
.SYNOPSIS
打开一个 OMP 交互会话。-Check 只用 RPC 检查启动状态，不向模型发送任务。
.EXAMPLE
./Start-OmpFlow.ps1 QAPlan ./qa-room -Check
.EXAMPLE
./Start-OmpFlow.ps1 QAVerify ./qa-room -RunTests
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position=0)]
    [ValidateSet('Dev', 'QAPlan', 'QAExplore', 'QAVerify')]
    [string]$Mode,
    [Parameter(Mandatory, Position=1)]
    [string]$Workspace,
    [switch]$RunTests,
    [switch]$Check
)
$ErrorActionPreference = 'Stop'
if ($RunTests -and $Mode -notin 'QAExplore', 'QAVerify') {
    throw '-RunTests 仅适用于 QAExplore 和 QAVerify。'
}
$room = Get-Item -LiteralPath $Workspace -Force
if (!$room.PSIsContainer -or $room.PSProvider.Name -ne 'FileSystem') {
    throw '工作目录必须是已存在的本地目录。'
}
$allSkills = @('scope', 'design', 'review', 'exploration', 'challenge', 'invariants')
$toolNames = @()
$isQA = $Mode -ne 'Dev'
$launch = @('--no-title', '--cwd', $room.FullName)
if ($isQA) {
    # QA 从团队单独准备的材料开始。CLI 参数不限制操作系统可访问的路径。
    $launch += @('--no-session', '--no-tools', '--no-skills', '--no-context-files', '--no-rules', '--no-extensions')
    $role = @'
你是独立 QA，直接向需求负责人汇报。先标明本轮所见材料、版本、允许操作和限制。
只使用负责人按轮提供的资料。若提前见过答案或实现，注明已知背景和受影响的结论。
未决的业务规则给出区分两种解释的例子。保留原预期和原记录。只使用获准的隔离数据。
不改产品、开发用例、共享配置或他人报告，不发布、不发通知。只在回复中交付，证据仅留在指定位置。
'@
} else {
    $definition = Get-Content -LiteralPath (Join-Path $PSScriptRoot '.omp/agents/feature-dev.md') -Raw -Encoding utf8
    $role = $definition -replace '(?s)\A---\r?\n.*?\r?\n---\r?\n', ''
    if (!$role.Trim() -or $role -eq $definition) { throw '无法读取开发角色正文。' }
}
switch ($Mode) {
    Dev {
        $skills = $allSkills
        if ($Check) { $launch += '--no-session' }
        else { $launch += @('--session-id', [guid]::NewGuid().ToString('D')) }
    }
    QAPlan {
        $skills = @('scope', 'design', 'review')
        $role += @'

本轮只根据消息中的业务事实和标准推导独立预期。对每条规则给出具体输入、应发生和禁止的结果、证据位置和未决项。
先交付独立清单。若随后收到无答案的场景，逐条算出预期并单独追加。停在揭示实现之前。
'@
    }
    QAExplore {
        $skills = @('exploration')
        $toolNames = @('read')
        $role += @'

只按已核准的黑盒任务书探索，使用隔离浏览器。只观察用户可见行为，保留逐步记录和证据编号，交付后停下。
缺少操作能力时只整理任务书与受阻项。
'@
    }
    QAVerify {
        $skills = $allSkills
        $toolNames = @('read', 'grep', 'glob')
        $role += @'

核对需求、已留存的独立预期、实际变更与待测构建。先调查回归范围并按授权验证，在交付初步结果后才接收开发答案。
按业务要求、工程标准、旧行为分别报告通过、失败、受阻或未执行。标出亲测、转引、静态分析与模型推演。
每个缺陷给稳定编号、依据、复现、预期、实际、影响和证据。复验沿用原编号、注明新版本，给出建议并列明剩余风险。
'@
    }
}
if ($RunTests) {
    $toolNames += 'bash'
    $launch += @('--approval-mode', 'always-ask')
    Write-Warning '已开放 shell。只在获准的隔离环境执行，审批设置无法保证文件只读。'
}
if ($toolNames.Count) { $launch += @('--tools', ($toolNames -join ',')) }
$marker = "[OMP workflow | $Mode]"
$launch += @('--append-system-prompt', "$marker`n$role")
$expected = foreach ($skill in $skills) {
    $path = Join-Path $PSScriptRoot ".omp/skills/test-$skill"
    if (!(Test-Path -LiteralPath (Join-Path $path 'SKILL.md') -PathType Leaf)) {
        throw "缺少 Skill 文件 $path"
    }
    $launch += @('--skill', $path)
    "skill:test-$skill"
}
if (!$Check) {
    & omp @launch
    if ($LASTEXITCODE -ne 0) { throw "OMP 退出码 $LASTEXITCODE" }
    return
}

# 只查询启动状态。不要输出系统提示、凭据、其他仓库信息或非本流程的技能名。
$requests = @('{"id":"state","type":"get_state"}', '{"id":"list","type":"get_available_commands"}')
$packets = $requests | & omp --mode rpc @launch
if ($LASTEXITCODE -ne 0) { throw "OMP RPC 退出码 $LASTEXITCODE" }
$frames = $packets | Where-Object { $_ -match '^\s*\{' } | ConvertFrom-Json -Depth 100 |
    Where-Object { $_.type -eq 'response' -and $_.success }
$state = ($frames | Where-Object id -EQ 'state').data
$commands = ($frames | Where-Object id -EQ 'list').data.commands
if ($state.messageCount -ne 0 -or !($state.systemPrompt -join "`n").Contains($marker)) {
    throw '未确认空会话和角色提示。请核对 OMP 版本和配置。'
}
$registered = @($commands | ForEach-Object name | Where-Object { $_ -like 'skill:*' })
$active = @($state.dumpTools | ForEach-Object name)
if ($null -eq $state.dumpTools -or ($expected | Where-Object { $_ -notin $registered }) -or
    ($isQA -and (($registered | Where-Object { $_ -notin $expected }) -or
    ($active | Where-Object { $_ -notin $toolNames }) -or ($toolNames | Where-Object { $_ -notin $active })))) {
    throw '工具或 Skill 与指定角色不符。请检查 OMP 的 Skill 命令开关和工具配置。'
}
[pscustomobject]@{
    Mode = $Mode
    Messages = $state.messageCount
    FlowSkills = $expected.Count
    Tools = if ($isQA) { if ($active.Count) { $active -join ',' } else { '无' } } else { '沿用项目' }
}
