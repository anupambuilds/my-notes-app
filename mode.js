// Sets light or dark before the first paint
{ let m; try { m = localStorage['notes.mode'] } catch { } document.documentElement.dataset.mode = m || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') }
