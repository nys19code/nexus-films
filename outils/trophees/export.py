import re,subprocess,sys,os
# python export.py <dossier> <sortie> [ids] : découpe tout.png (8 colonnes), ou seulement les coupes nommées, dessinées dans le même ordre
d,out=sys.argv[1:3]; os.makedirs(out,exist_ok=True)
ids=re.findall(r"^  '([\w-]+)': \{",open(d+'/liste.js',encoding='utf-8').read(),re.M); ids=sys.argv[3].split(',') if len(sys.argv)>3 else ids; print(len(ids),'trophees')
from concurrent.futures import ThreadPoolExecutor
def one(a):
    i,n=a; subprocess.run(['ffmpeg','-v','error','-y','-i',d+'/tout.png','-vf',f'crop=480:480:{i%8*480}:{i//8*480}','-c:v','libwebp','-quality','86','-pix_fmt','yuva420p','-frames:v','1',f'{out}/{n}.webp'],check=True)
with ThreadPoolExecutor(4) as p: list(p.map(one,enumerate(ids)))
print(sum(os.path.getsize(f'{out}/{n}.webp') for n in ids)//1024,'Ko')
