# Deprecated name. decision kernel replaced the Qwen local-classifier GGUF.
& (Join-Path $PSScriptRoot "start-kernel.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "decision kernel server exited $LASTEXITCODE"
}
