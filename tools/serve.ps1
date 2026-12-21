# Small local web server for testing: http://localhost:8780
param([int]$Port = 8780)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path.TrimEnd('\') + '\'
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css'; '.js'='text/javascript'; '.json'='application/json'; '.gif'='image/gif' }
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Serving http://localhost:$Port (Ctrl+C to stop)"
while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
        $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
        if (-not $path) { $path = 'index.html' }
        $file = [IO.Path]::GetFullPath((Join-Path $root $path))
        if ($file.StartsWith($root) -and (Test-Path -LiteralPath $file -PathType Leaf)) {
            $bytes = [IO.File]::ReadAllBytes($file)
            $type = $types[[IO.Path]::GetExtension($file)]
            if ($type) { $context.Response.ContentType = $type }
            $context.Response.Headers.Add('Cache-Control', 'no-store')
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else { $context.Response.StatusCode = 404 }
    } catch {} finally { $context.Response.Close() }
}
