"""Populate the local demo only. Requires requests and Pillow."""
from io import BytesIO
from random import Random
from datetime import datetime, timedelta, timezone
import requests
from PIL import Image, ImageDraw

BASE = "http://127.0.0.1:32883/api/"
NAMES = ["admin", "usera", "userb", "userc"]


def api(method, route, user=None, **kwargs):
    headers = {"Authorization": "Bearer " + user["accessToken"]} if user else {}
    response = requests.request(method, BASE + route, headers=headers, timeout=30, **kwargs)
    response.raise_for_status()
    return response.json() if response.content else None


def accounts():
    users = []
    for name in NAMES:
        credentials = dict(email=name + "@example.org", password=name)
        if name == "admin":
            if not api("GET", "server/config")["isInitialized"]:
                api("POST", "auth/admin-sign-up", json=dict(name=name, **credentials))
        elif not any(u["email"] == credentials["email"] for u in api("GET", "admin/users", users[0])):
            api("POST", "admin/users", users[0], json=dict(name=name, shouldChangePassword=False, **credentials))
        u = api("POST", "auth/login", json=credentials)
        if u["shouldChangePassword"]:
            api("PATCH", "admin/users/" + u["userId"], u, json={"shouldChangePassword": False})
            u = api("POST", "auth/login", json=credentials)
        assert not u["shouldChangePassword"]
        print(name, u["isAdmin"], u["isOnboarded"])
        users.append(u)
    return users


def landscape(index):
    scene, frame = divmod(index, 4)
    rng = Random(scene)
    w, h = (800, 1200) if scene % 3 == 1 else (1200, 800)
    palette = [
        ("#26447b", "#ffb091", "#fae5b7", "#26354c"),
        ("#4198ac", "#fff1ca", "#fff5c9", "#134f51"),
        ("#533569", "#fd818a", "#ffc06d", "#281c44"),
        ("#162447", "#3395a2", "#defffd", "#11263a"),
        ("#ce6643", "#ffdf93", "#fff3bd", "#632f46"),
    ][scene % 5]
    im = Image.linear_gradient("L").resize((w, h))
    from PIL import ImageOps
    im = ImageOps.colorize(im, palette[0], palette[1])
    draw = ImageDraw.Draw(im)
    x, y = rng.randint(130, w-130) + frame*10, rng.randint(140, h//2)
    radius = rng.randint(55, 117)
    draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=palette[2])
    for layer in range(5):
        path = [(x, rng.randint(int(h*.33), int(h*.61)) + layer*h//10)
                for x in range(-200, w+220, 130)]
        draw.polygon(path + [(w+200, h), (-200, h)], palette[3] + "ff")
        if layer < 4:
            im = Image.blend(im, Image.new("RGB", im.size, palette[1]), .21)
            draw = ImageDraw.Draw(im)
    for _ in range(8):
        x, y = rng.randrange(w//2)+frame*30, rng.randrange(50, h//3)
        draw.line([(x-12,y-6),(x,y),(x+12,y-6)], palette[3], 3)
    stream = BytesIO()
    im.save(stream, "JPEG", quality=93)
    return stream.getvalue()


def populate(users):
    api("POST", "system-metadata/admin-onboarding", users[0], json={"isOnboarded": True})
    assets = []
    for owner, user in enumerate(users):
        api("PUT", "users/me/onboarding", user, json={"isOnboarded": True})
        for index in range(owner, 64, 4):
            scene, frame = divmod(index, 4)
            date = (datetime(2026, 1+scene//4, 3+scene%4, 14, tzinfo=timezone.utc)
                    + timedelta(seconds=frame*3)).isoformat()
            filename = f"Landscape-{scene+1:02}-{frame+1}.jpg"
            data = dict(fileCreatedAt=date, fileModifiedAt=date)
            asset = api("POST", "assets", user, files={"assetData": (filename, landscape(index), "image/jpeg")}, data=data)
            assets.append((index, owner, asset["id"]))
    albums = api("GET", "albums", users[0])
    for title, indices in [("Vacances", range(32)), ("Famille", range(20, 48)),
                           ("Week-end", range(40, 60)), ("Privé", [0, 60])]:
        private = title == "Privé"
        roles = [] if private else [
            dict(userId=u["userId"], role="viewer" if i == 3 and title != "Week-end" else "editor")
            for i, u in enumerate(users) if i]
        album = next((a for a in albums if a["albumName"] == title), None)
        if not album:
            album = api("POST", "albums", users[0], json=dict(albumName=title, albumUsers=roles))
        for owner, user in enumerate(users):
            ids = [key for i, o, key in assets if i in indices and o == owner]
            if ids:
                if owner == 3 and title != "Week-end":
                    continue
                contributor = user
                api("PUT", "albums/"+album["id"]+"/assets", contributor, json={"ids":ids})
        print(title, api("GET", "albums/"+album["id"], users[0])["assetCount"])


if __name__ == "__main__":
    populate(accounts())
