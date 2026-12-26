// The round table as pixel art. Everything is drawn here from letters and rectangles; there are no image files.
const W=130,H=100
const palette={k:'#1b1c2e',w:'#e9ecf5',g:'#9aa3bd',d:'#5d6580',G:'#5cf2a5',t:'#1f9d7a',T:'#8ff0cf',b:'#2447a8',B:'#4d7cf0',c:'#bfe0ff',
  o:'#f2a541',r:'#e2574c',h:'#4b2e2a',H:'#6d443b',s:'#f3c9a5',p:'#6a55ea',P:'#4d3cc0',y:'#ffd76a',n:'#7a4a2b',N:'#5d3620',m:'#a5673d'}
const people={
  codex:['......GG......','......dd......','..wwwwwwwwww..','.wwwwwwwwwwww.','.wkkkkkkkkkkw.','dwkGkkkkkkkkwd','dwkkGkkkkkkkwd','dwkGkkGGGkkkwd','.wkkkkkkkkkkw.','.gwwwwwwwwwwg.',
    '....dddddd....','..tttttttttt..','.tttttTTttttt.','.tttttTTttttt.','.ww.tttttt.ww.','....dd..dd....'],
  antigravity:['....wwwwww....','..wwwwwwwwww..','.wwbbbbbbbbww.','.wbbccbbbbbbw.','.wbccbbbbbbbw.','owbbbbbbbbbbwo','owbbwbbbbwbbwo','.wbbwbbbbwbbw.','.wwbbbbbbbbww.','..wwwwwwwwww..',
    '...oooooooo...','..wwwwwwwwww..','.wwwrrwwBBwww.','.wwwwwwwwwwww.','.gg.wwwwww.gg.','....oo..oo....'],
  you:['....hhhhhh....','..hhhhhhhhhh..','.hhHhhhhhhhhh.','.hhhhhhhhHhhh.','.hhhhhhhhhhhh.','shhhhhhhhhhhhs','shhhhhhhhhhhhs','.hhhhhhhhhhhh.','..hhhhhhhhhh..','....ssssss....',
    '..pppPPPPppp..','.ppppPPPPpppp.','.pppppPPppppp.','.pppppppppppp.','.ss.pppppp.ss.','....PP..PP....'],
  chair:['..............','...NNNNNNNN...','..NmmmmmmmmN..','..NmNNNNNNmN..','..NmNmmmmNmN..','..NmNmmmmNmN..','..NmNNNNNNmN..','..NmmmmmmmmN..','..NNNNNNNNNN..','..Nm......mN..']
}
// The same figures' faces, for the cards.
const face=(ctx,who,x,y)=>people[who].slice(0,10).forEach((row,j)=>[...row].forEach((c,i)=>{
  if (c!=='.') {ctx.fillStyle=palette[c];ctx.fillRect(x+i,y+j,1,1)}
}))
export function portrait(who) {
  const c=document.createElement('canvas')
  c.width=14
  c.height=10
  c.className='face'
  // From behind there is no face to show.
  if (who==='you') {
    const ctx=c.getContext('2d')
    ;['....hhhhhh....','..hhhhhhhhhh..','.hhhhhhhhhhhh.','.hhssssssssHh.','.hssssssssssh.','.sskssssskkss.','.sskssssskkss.','.ssssssssssss.','..sssrrrsss...','....ssssss....'].forEach((row,j)=>[...row].forEach((p,i)=>{
      if (p!=='.') {ctx.fillStyle=palette[p];ctx.fillRect(i,j,1,1)}
    }))
  } else face(c.getContext('2d'),who,0,0)
  return c
}
// Places around the table: where a figure stands, and where its cards land.
const places=[{x:11,y:44,card:[41,57]},{x:105,y:44,card:[78,57]},{x:58,y:21,card:[59,47]}],mine={x:58,y:81,card:[59,68]}

export class Scene {
  constructor(canvas,{pick}) {
    this.canvas=canvas
    canvas.width=W
    canvas.height=H
    this.ctx=canvas.getContext('2d')
    this.seats=[]
    this.cards=[]
    this.flying=new Map()
    this.frame=0
    this.still=matchMedia('(prefers-reduced-motion: reduce)').matches
    this.room=this.background()
    canvas.onclick=e=>{
      const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)/b.width*W,y=(e.clientY-b.top)/b.height*H
      const card=this.spots().reverse().find(s=>x>=s.x-2 && x<=s.x+9 && y>=s.y-2 && y<=s.y+9)
      if (card) return pick({card:card.id})
      const i=places.findIndex(p=>x>=p.x-4 && x<=p.x+18 && y>=p.y-6 && y<=p.y+18)
      if (i>=0) pick({seat:i})
    }
  }
  set(seats,cards) {
    const known=new Set(this.cards.map(c=>c.id)),first=!this.cards.length
    this.seats=seats
    this.cards=cards.filter(c=>!c.failed)
    // Cards that were there before the table came into view do not fly in.
    if (!first && !this.still) for (const c of this.cards) if (!known.has(c.id)) this.flying.set(c.id,0)
    this.draw()
  }
  start() {
    clearInterval(this.timer)
    this.draw()
    if (!this.still) this.timer=setInterval(()=>{
      if (document.hidden) return
      this.frame++
      this.draw()
    },110)
  }
  stop() {clearInterval(this.timer)}
  place(who) {
    if (who==='you') return mine
    return places[Math.max(0,this.seats.findIndex(s=>s.id===who))]
  }
  // The newest cards of each seat, side by side in front of it.
  spots() {
    const spots=[],count={}
    for (const c of this.cards.slice().reverse()) {
      const n=count[c.who]=(count[c.who]||0)+1
      if (n>4) continue
      const [x,y]=this.place(c.who).card
      spots.unshift({id:c.id,who:c.who,sum:c.kind==='sum',x:x+((n-1)%2)*9-1,y:y+(n>2?4:0)+((n-1)%2)*2-2,from:this.place(c.who)})
    }
    return spots
  }
  rect(x,y,w,h,color,ctx=this.ctx) {ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h)}
  figure(who,x,y,ctx=this.ctx) {
    people[who].forEach((row,j)=>[...row].forEach((c,i)=>{if (c!=='.') this.rect(x+i,y+j,1,1,palette[c],ctx)}))
  }
  // A flat ellipse with hard edges.
  disc(cx,cy,rx,ry,color,ctx) {
    for (let y=-ry;y<=ry;y++) {
      const w=Math.round(rx*Math.sqrt(1-y*y/(ry*ry+ry)))
      this.rect(cx-w,cy+y,2*w,1,color,ctx)
    }
  }
  background() {
    const c=document.createElement('canvas')
    c.width=W
    c.height=H
    const ctx=c.getContext('2d'),r=(...a)=>this.rect(...a,ctx)
    r(0,0,W,27,'#3a3d63')
    for (let x=0;x<W;x+=10) r(x,0,1,27,'#343757')
    r(0,25,W,2,'#23253f')
    for (let y=27;y<H;y+=8) for (let x=0;x<W;x+=8) r(x,y,8,8,(x+y-27)/8%2?'#6b5d7b':'#635572')
    // Window with the night outside.
    r(8,4,30,17,'#23253f')
    r(10,6,26,13,'#182250')
    for (const [x,y] of [[13,8],[19,12],[24,7],[31,14],[28,10],[16,16]]) r(x,y,1,1,'#ffe9a8')
    r(30,7,3,3,'#ffe9a8')
    r(22,6,2,13,'#23253f')
    // Shelf.
    r(92,3,30,19,'#4d2f1f')
    for (const y of [4,13]) {
      r(94,y,26,8,'#2d1b13')
      const colors=['#e2574c','#f2a541','#4d7cf0','#1f9d7a','#e9ecf5','#6a55ea']
      for (let i=0,x=95;x<118;i++) {
        const w=2+(i*7+y)%2,h=5+(i*5+y)%3
        r(x,y+8-h,w,h,colors[(i*5+y)%6])
        x+=w+((i+y)%4?0:2)
      }
    }
    // Board on the wall.
    r(46,3,38,15,'#d9c6a0')
    r(47,4,36,13,'#254a40')
    r(50,7,14,1,'#a9d8c4');r(50,10,20,1,'#a9d8c4');r(50,13,9,1,'#a9d8c4');r(74,7,5,5,'#f2a541');r(75,8,3,3,'#254a40')
    // Rug and table.
    this.disc(65,66,58,30,'#7d3f56',ctx)
    this.disc(65,66,54,27,'#92506a',ctx)
    this.disc(65,69,38,19,'#40261a',ctx)
    this.disc(65,65,38,19,'#7a4a2b',ctx)
    this.disc(65,62,38,19,'#a5673d',ctx)
    this.disc(65,61,35,16,'#bb7b4b',ctx)
    for (const [x,y,w] of [[42,56,14],[70,52,16],[52,72,20],[80,64,12],[36,63,9]]) r(x,y,w,1,'#ac6e42')
    return c
  }
  bubble(x,y,seat) {
    this.rect(x,y,15,9,palette.k)
    this.rect(x+1,y+1,13,7,'#fff')
    this.rect(x+6,y+9,3,1,palette.k)
    this.rect(x+7,y+8,1,1,'#fff')
    if (seat.partial) {
      // Writing: lines that grow.
      const n=this.still?18:this.frame%20
      this.rect(x+3,y+3,Math.min(9,n),1,palette.p)
      if (n>9) this.rect(x+3,y+5,Math.min(7,n-9),1,palette.p)
    } else for (let i=0;i<3;i++) this.rect(x+3+i*4,y+4-(!this.still && (this.frame>>2)%3===i?1:0),2,2,palette.d)
  }
  paper(s,x,y) {
    const color={codex:palette.t,antigravity:palette.B,you:palette.p}[s.who]
    this.rect(x+1,y+1,8,8,'#40261a88')
    this.rect(x,y,8,8,s.sum?palette.y:'#fffdf4')
    this.rect(x,y,8,2,color)
    this.rect(x+1,y+3,6,1,'#9a93a8')
    this.rect(x+1,y+5,4,1,'#9a93a8')
  }
  draw() {
    const {ctx}=this
    ctx.drawImage(this.room,0,0)
    const spots=this.spots()
    places.forEach((p,i)=>{
      const seat=this.seats[i]
      if (!seat?.id) return this.figure('chair',p.x,p.y+3)
      // Busy ones nod, the others breathe now and then. The astronaut floats.
      const beat=this.still?0:seat.busy?(this.frame>>1)%2:seat.id==='antigravity'?(this.frame>>3)%2:(this.frame+i*9)%28<3?1:0
      this.rect(p.x+2,p.y+15,10,2,'#2a22384d')
      this.figure(seat.id,p.x,p.y-beat)
      if (seat.id==='codex' && !this.still && this.frame%30<2) this.rect(p.x+3,p.y+5-beat,7,3,palette.k)
      if (seat.busy) this.bubble(Math.min(W-16,Math.max(1,p.x)),p.y-12,seat)
    })
    for (const s of spots) {
      let {x,y}=s
      const step=this.flying.get(s.id)
      if (step!==undefined) {
        const t=Math.min(1,step/6)
        x=s.from.x+3+(x-s.from.x-3)*t
        y=s.from.y+(y-s.from.y)*t-Math.sin(t*Math.PI)*9
        if (t===1) this.flying.delete(s.id)
        else this.flying.set(s.id,step+1)
      }
      this.paper(s,Math.round(x),Math.round(y))
    }
    this.figure('you',mine.x,mine.y+(!this.still && (this.frame+15)%36<3?1:0))
  }
}
