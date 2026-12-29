"""Extract literal parameters from the pinned R sources in NOTICE. Run from the Rust root."""
from pathlib import Path
import csv,re,sys
root=Path(sys.argv[1])/'R'
def source(name):
 return '\n'.join(re.sub(' +',' ',a.partition('#')[0].strip()) for a in (root/(name+'.R')).read_text().splitlines() if a.partition('#')[0].strip())
def export(name,rows):
 with open('src/'+name+'.csv','w',newline='') as f:csv.writer(f,lineterminator='\n').writerows(rows)
 print(name,len(rows))
s=source('standardizeSpeciesName')
names={}
for m in re.finditer(r'if\s*\((forestInventorySource[^)]+)\)|speciesTable\[(.*?),\s*newSpeciesName := "([^"]+)"\]',s,re.S):
 if m[1]:sources=re.findall('"([^"]+)"',m[1]);continue
 g=re.findall('Genus == "([^"]+)"',m[2])
 for sp in re.findall('Species == "([^"]+)"',m[2]):
  for f in sources:names[f,g[0]if g else '',sp]=m[3]
export('species',[(*k,v)for k,v in names.items()])
s=source('convertSI2SI');rules=[]
for line in s.splitlines():
 if 'env_dave_functions$convert_'in line:n=line.split('convert_')[1].split()[0]
 if '~'not in line:continue
 cond,rhs=line.split('~');rhs=rhs.strip().rstrip(', )')
 options=re.findall(r'inp\$(\w+)_si',cond);sp=re.findall(r'inp\$(\w+)_si',rhs)
 assert len(sp)==1 and len(options)<=1,line
 region='dry' if 'subzone'in cond else 'inland' if '!inp'in cond else 'coast' if 'bec_zone'in cond else ''
 expr=re.sub(r'inp\$\w+_si','x',rhs).replace(' ','')
 if expr=='x':a,b='0','1'
 elif expr.startswith('x*'):a,b='0',expr[2:]
 else:a,b=expr.removesuffix('*x').split('+')
 float(a);float(b)
 rules.append((n,options[0]if options else '',region,sp[0],a,b))
export('si',rules)
s=source('biomassCalculator').replace(' | individualSpecies == "black cottonwood"', '')
rows=[]
for j,block in enumerate(s.split('for (individualSpecies in uniqueSpecies){')[1:]):
 parts=re.split(r'(?:} else )?if\s*\(individualSpecies\s*==\s*"([^"]+)"\)\s*\{',block)
 for sp,body in zip(parts[1::2],parts[2::2]):
  for i,frag in enumerate(body.split('tempdatatable[species == individualSpecies,')[:-1]):
   parts0=re.split(r'if\s*\(paperSource\s*==\s*"Lambert2005"\)\s*\{',frag)
   segments=parts0[-1].split('} else {') if len(parts0)>1 else [frag]
   for num,chunk in enumerate(segments):
    cf=dict(re.findall(r'(wood[123]|branches[123]|foliage[123]|bark[123])\s*(?:<-|=)\s*([-0-9.]+)',chunk))
    assert len(cf)==(8 if j==0 else 12),(sp,cf)
    for code in (['L','U']if len(segments)==1 else ['LU'[num]]):
     for species in (['*']if i else ['red alder','black cottonwood'] if sp=='red alder' else [sp]):
      rows.append((species,code if j else code+'D',*[cf.get(key+str(a),'0') for key in ('wood','bark','branches','foliage') for a in [1,2,3]]))
assert len(rows)==len(set(r[:2]for r in rows))
export('biomass',rows)
