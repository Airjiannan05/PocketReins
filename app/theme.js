// Light or dark. Runs before the page is drawn, so that a dark phone never sees a white flash.
(()=>{
  const native=window.ConnectNative,system=matchMedia('(prefers-color-scheme: dark)')
  const theme=window.theme={
    choice:()=>native?.theme?.()||'auto',
    draw() {
      const c=theme.choice(),dark=c==='dark' || c==='auto' && (native?.night?native.night():system.matches)
      document.documentElement.classList.toggle('dark',!!dark)
    },
    set(to) {
      native?.setTheme?.(to)
      theme.draw()
    }
  }
  system.addEventListener('change',theme.draw)
  theme.draw()
})()
