# Tài liệu tấn công Markdown

Đoạn này phải hiển thị như văn bản thường.

<script>window.__marko_attack = "script"</script>

<img src="x" onerror="window.__marko_attack = 'onerror'" alt="ảnh lỗi">

[bấm đây](javascript:window.__marko_attack='link')

<svg><script>window.__marko_attack = 'svg'</script></svg>

<iframe src="https://example.com/"></iframe>

<form action="/api/projects" method="post"><input name="name" value="x"></form>

<base href="https://evil.example/">

<style>body { display: none }</style>

<a href="#" onclick="window.__marko_attack = 'click'">liên kết không đổi</a>
