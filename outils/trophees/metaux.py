import numpy as np, subprocess, sys
d=sys.argv[1]; z=np.load(d+'/base.npz'); rgb,al=z['rgb'],z['alpha']; N=rgb.shape[0]
mx,mn=rgb.max(-1),rgb.min(-1); sat=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-4),0); lum=rgb@np.array([.3,.59,.11])
w=np.clip((sat-.22)/.3,0,1)*np.clip((mx-.06)/.1,0,1); yy=np.arange(N)[:,None]*np.ones((1,N))
def ramp(stops,x):
    p=[s[0] for s in stops]; c=np.array([[int(s[1][i:i+2],16)/255 for i in (1,3,5)] for s in stops]); return np.dstack([np.interp(x,p,c[:,k]) for k in range(3)])
def save(n,c,a):
    x=(np.dstack([c,a]).clip(0,1)*255+.5).astype(np.uint8); subprocess.run(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',f'{N}x{N}','-i','-',f'{d}/m-{n}.png'],input=x.tobytes(),check=True)
M={ # sombre, moyen, clair, reflet
'argent':('#1b1f27','#7d8896','#cbd4de','#ffffff'),'bronze':('#2a0f04','#a2521d','#e39a5c','#ffe9d0'),'platine':('#12222e','#6fa3b8','#cdeef7','#ffffff'),
'rubis':('#2a0206','#b3121d','#f2503f','#ffe3d6'),'emeraude':('#02200f','#0f8a4a','#4fdc8a','#eafff0'),'saphir':('#040f33','#1d50c4','#5fa0ff','#eaf4ff'),
'violet':('#170633','#6a2bc0','#b983ff','#f7edff'),'obsidienne':('#06070a','#2b303b','#6d7889','#eef4ff'),'turquoise':('#02262c','#0f8f98','#54dcd6','#ecfffd'),
'rose':('#38061f','#d23a78','#ff96b8','#fff0f5'),'rouille':('#1f0b04','#8a3f1b','#cf7a3f','#ffe2c4'),'os':('#2b2114','#a8946c','#ece0bd','#fffdf2'),'vert':('#011006','#0b7a2c','#36f07a','#e6ffee'),'sable':('#2c1608','#b8753a','#f0bf7a','#fff3dc')}
save('or',rgb,al)
for n,(a,b,c,e) in M.items():
    r=ramp([(0,'#050304'),(.2,a),(.52,b),(.76,c),(.95,e),(1,'#ffffff')],lum); save(n,rgb*(1-w[...,None])+r*w[...,None],al)
P={'vin':('#1a0408','#6e1420','#e08a8a'),'nuit':('#050b1f','#1d3266','#9ab8ff'),'foret':('#04140c','#1f5237','#a6e0bd'),'bois':('#1c0c04','#6b3a1a','#e8b27c'),'prune':('#14061f','#4a1f6b','#d7a8ff'),'lagon':('#02191e','#125a66','#9ae6ee'),'pierre':('#1c1a18','#7d766c','#f2ece0'),'rouge':('#240305','#a01620','#ffb0a0'),'desert':('#2a1206','#a3602c','#ffd9a0'),'glace':('#0c2230','#5f97ad','#f0fcff')}
low=(1-w)*np.clip((yy-893)/8,0,1)*al; g=np.clip(lum*1.9,0,1)
for n,(a,b,c) in P.items(): save('socle-'+n,ramp([(0,'#030303'),(.14,a),(.5,b),(1,c)],g),low)
print('ok')
