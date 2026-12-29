import json, os, urllib.request, sys

API="https://api.polyhaven.com"
def get(url):
    req=urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
    return json.load(urllib.request.urlopen(req, timeout=60))

assets=get(API+"/assets?t=textures")
print("textures available:", len(assets))
want={
 "grass": (["aerial_grass_rock","grass_medium_01","forest_ground_04","brown_mud_rocks_01"], "terrain"),
 "dirt":  (["brown_mud_leaves_01","brown_mud","forest_ground_01"], "terrain"),
 "rock":  (["rock_face_03","rock_boulder_dry","rocky_terrain_02","rocky_terrain"], "rock"),
 "wood":  (["wood_planks","plank_flooring_04","wood_planks_dirt"], "wood"),
 "concrete": (["concrete_wall_008","concrete_floor_02","concrete_wall_004"], "concrete"),
 "metal": (["metal_plate","metal_plate_02","metal_rust"], "metal"),
}
picked={}
for key,(prefs,cat) in want.items():
    choice=None
    for p in prefs:
        if p in assets: choice=p; break
    if not choice:
        for aid,a in assets.items():
            if cat in a.get("categories",[]): choice=aid; break
    picked[key]=choice
print(picked)
os.makedirs("public/textures", exist_ok=True)
manifest={}
for key,aid in picked.items():
    if not aid: continue
    files=get(f"{API}/files/{aid}")
    entry={}
    for mapname in ["Diffuse","nor_gl","Rough","arm"]:
        node=files.get(mapname,{}).get("1k",{})
        url=(node.get("jpg") or node.get("png") or {}).get("url")
        if not url: continue
        ext=os.path.splitext(url)[1]
        fn=f"public/textures/{key}_{mapname.lower()}{ext}"
        try:
            req=urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
            data=urllib.request.urlopen(req, timeout=120).read()
            open(fn,"wb").write(data)
            entry[mapname]=os.path.basename(fn)
            print("ok", fn, len(data)//1024, "KB")
        except Exception as e:
            print("fail", url, e)
    manifest[key]={"asset":aid,"files":entry}
json.dump(manifest, open("public/textures/manifest.json","w"), indent=1)

# HDRI
hd="kloofendal_48d_partly_cloudy_puresky"
try:
    f=get(f"{API}/files/{hd}")
    url=f["hdri"]["1k"]["hdr"]["url"]
    req=urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
    data=urllib.request.urlopen(req, timeout=180).read()
    open("public/hdri/sky_1k.hdr","wb").write(data)
    print("hdri ok", len(data)//1024, "KB", hd)
except Exception as e:
    print("hdri fail", e)
