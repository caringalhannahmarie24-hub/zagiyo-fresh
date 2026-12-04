(() => {
  const cfg = window.ZAGIYO_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey &&
    !cfg.supabaseUrl.includes("PASTE_") && !cfg.supabaseAnonKey.includes("PASTE_");
  const client = configured && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  const $ = id => document.getElementById(id);
  const audio = $("audio");
  let tracks = [], currentIndex = -1, favorites = new Set(), showFavorites = false, isAdmin = false;
  let activeBlobUrl = null;
  const offlineSaved = new Set();
  const DB_NAME = "zagiyo-offline", DB_VERSION = 1;

  const fmt = s => { if (!Number.isFinite(Number(s))) return "0:00"; const n=Math.max(0,Math.floor(Number(s))); return `${Math.floor(n/60)}:${String(n%60).padStart(2,"0")}`; };
  const safe = s => String(s || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const publicUrl = path => path && client ? client.storage.from(cfg.storageBucket || "music").getPublicUrl(path).data.publicUrl : "";

  function openOfflineDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("Offline storage is not supported in this browser."));
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", {keyPath:"key"});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function dbGet(key) {
    const db = await openOfflineDB();
    return new Promise((resolve,reject) => {
      const req=db.transaction("items","readonly").objectStore("items").get(key);
      req.onsuccess=()=>resolve(req.result || null); req.onerror=()=>reject(req.error);
      req.transaction.oncomplete=()=>db.close();
    });
  }
  async function dbPut(item) {
    const db = await openOfflineDB();
    return new Promise((resolve,reject) => {
      const tx=db.transaction("items","readwrite");
      tx.objectStore("items").put(item);
      tx.oncomplete=()=>{db.close();resolve();}; tx.onerror=()=>{db.close();reject(tx.error);};
    });
  }
  async function refreshOfflineSaved() {
    offlineSaved.clear();
    try {
      const db=await openOfflineDB();
      const req=db.transaction("items","readonly").objectStore("items").getAll();
      const rows=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);});
      db.close();
      rows.filter(x=>x.key.startsWith("track:") && x.audioBlob).forEach(x=>offlineSaved.add(String(x.track.id)));
    } catch(e) { console.warn("Offline storage unavailable",e); }
  }
  async function saveLibraryMetadata(list) {
    try { await dbPut({key:"library", tracks:list}); } catch(e) { console.warn("Could not save offline library",e); }
  }
  async function loadOfflineLibrary() {
    const saved=await dbGet("library");
    tracks=saved?.tracks || [];
    await refreshOfflineSaved();
    renderTracks();
  }
  async function saveTrackOffline(track) {
    const url=publicUrl(track.audio_path);
    if(!url) throw new Error("The music file link is unavailable.");
    const response=await fetch(url);
    if(!response.ok) throw new Error("Could not download this track. Please try again while online.");
    const audioBlob=await response.blob();
    let coverBlob=null;
    const coverUrl=publicUrl(track.cover_path);
    if(coverUrl) {
      try { const coverResponse=await fetch(coverUrl); if(coverResponse.ok) coverBlob=await coverResponse.blob(); } catch(e) {}
    }
    await dbPut({key:`track:${track.id}`,track,audioBlob,coverBlob,savedAt:Date.now()});
    offlineSaved.add(String(track.id));
    renderTracks();
  }

  function updateConnectionStatus() {
    const el=$("connectionStatus");
    if(!el) return;
    el.textContent=navigator.onLine ? "Online" : "Offline";
    el.classList.toggle("is-offline",!navigator.onLine);
  }
  window.addEventListener("online",()=>{updateConnectionStatus(); if(client) loadTracks();});
  window.addEventListener("offline",updateConnectionStatus);
  updateConnectionStatus();

  function renderTracks() {
    const q = $("searchTracks").value.trim().toLowerCase();
    const visible = tracks.filter(t => (!showFavorites || favorites.has(t.id)) &&
      (`${t.title} ${t.composer || ""}`).toLowerCase().includes(q));
    $("trackCount").textContent = `${tracks.length} ${tracks.length === 1 ? "piece" : "pieces"}`;
    if (!visible.length) {
      $("trackGrid").innerHTML = `<div class="empty-state"><div class="empty-icon">♫</div><h3>${tracks.length ? "No pieces found." : "Your Study Corner is being prepared."}</h3><p>${tracks.length ? "Try another title or composer." : "Connect while online to load music. Tracks saved for offline use will appear here when you return."}</p></div>`;
      return;
    }
    $("trackGrid").innerHTML = visible.map(t => {
      const idx = tracks.findIndex(x => x.id === t.id), cover = publicUrl(t.cover_path);
      const saved=offlineSaved.has(String(t.id));
      return `<article class="track-card"><div class="cover">${cover ? `<img src="${safe(cover)}" alt="">` : "♫"}</div><div class="track-meta"><div><h3>${safe(t.title)}</h3><p>${safe(t.composer || "Classical instrumental")}</p></div><button class="heart ${favorites.has(t.id)?"active":""}" data-fav="${safe(t.id)}" aria-label="Favorite">♡</button></div><button class="card-play" data-play="${idx}">▶ &nbsp; Play piece ${t.duration_seconds ? `· ${fmt(t.duration_seconds)}` : ""}</button><button class="offline-save ${saved?"saved":""}" data-offline="${safe(t.id)}" ${saved?"disabled":""}>${saved?"✓ Saved for offline":"↓ Save for offline"}</button></article>`;
    }).join("");
  }

  async function loadTracks() {
    if (!client) {
      await loadOfflineLibrary();
      if(!tracks.length) $("trackGrid").innerHTML = `<div class="empty-state"><div class="empty-icon">♫</div><h3>Music library unavailable.</h3><p>Reconnect to the internet and check the Supabase settings to load your music.</p></div>`;
      return;
    }
    if(!navigator.onLine) { await loadOfflineLibrary(); return; }
    const { data, error } = await client.from("music_tracks").select("*").eq("is_published", true).order("created_at", {ascending:false});
    if (error) {
      await loadOfflineLibrary();
      if(!tracks.length) $("trackGrid").innerHTML = `<div class="empty-state"><h3>Music library unavailable.</h3><p>${safe(error.message)}</p></div>`;
      return;
    }
    tracks = data || [];
    await saveLibraryMetadata(tracks);
    await refreshOfflineSaved();
    renderTracks();
  }

  async function playAt(index) {
    if (!tracks.length) return;
    currentIndex = (index + tracks.length) % tracks.length;
    const t = tracks[currentIndex];
    let src="";
    try {
      const cached=await dbGet(`track:${t.id}`);
      if(cached?.audioBlob) {
        if(activeBlobUrl) URL.revokeObjectURL(activeBlobUrl);
        activeBlobUrl=URL.createObjectURL(cached.audioBlob); src=activeBlobUrl;
      } else if(navigator.onLine) src=publicUrl(t.audio_path);
      else { alert("This track has not been saved for offline listening. Connect to the internet and choose “Save for offline” first."); return; }
    } catch(e) {
      if(navigator.onLine) src=publicUrl(t.audio_path);
      else { alert("This track is not available offline."); return; }
    }
    if (!src) return;
    audio.src = src; audio.play().catch(()=>{});
    $("player").hidden = false; $("playerTitle").textContent = t.title;
    $("playerComposer").textContent = t.composer || "Classical instrumental";
    $("playerCover").textContent = "♫";
    const c = publicUrl(t.cover_path); if (c) $("playerCover").innerHTML = `<img src="${safe(c)}" style="width:100%;height:100%;object-fit:cover" alt="">`;
    $("playPause").textContent = "Ⅱ";
  }

  $("trackGrid").addEventListener("click", async e => {
    const p=e.target.closest("[data-play]"), f=e.target.closest("[data-fav]"), d=e.target.closest("[data-offline]");
    if (p) playAt(Number(p.dataset.play));
    if (f) { const id=f.dataset.fav; favorites.has(id)?favorites.delete(id):favorites.add(id); renderTracks(); }
    if (d) {
      const track=tracks.find(t=>String(t.id)===d.dataset.offline);
      if(!track) return;
      d.disabled=true; d.textContent="Saving…";
      try { await saveTrackOffline(track); }
      catch(err) { d.disabled=false; d.textContent="↓ Save for offline"; alert(err.message || "Could not save this track."); }
    }
  });
  $("searchTracks").addEventListener("input", renderTracks);
  $("allTracks").onclick=()=>{showFavorites=false;$("allTracks").classList.add("active");$("favoriteTracks").classList.remove("active");renderTracks();};
  $("favoriteTracks").onclick=()=>{showFavorites=true;$("favoriteTracks").classList.add("active");$("allTracks").classList.remove("active");renderTracks();};
  $("playPause").onclick=()=>{if(audio.paused){audio.play().catch(()=>{});$("playPause").textContent="Ⅱ";}else{audio.pause();$("playPause").textContent="▶";}};
  $("prevTrack").onclick=()=>playAt(currentIndex-1); $("nextTrack").onclick=()=>playAt(currentIndex+1);
  $("volume").oninput=e=>audio.volume=Number(e.target.value);
  audio.ontimeupdate=()=>{if(audio.duration){$("progress").value=audio.currentTime/audio.duration*100;$("currentTime").textContent=fmt(audio.currentTime);$("totalTime").textContent=fmt(audio.duration);}};
  $("progress").oninput=e=>{if(audio.duration)audio.currentTime=Number(e.target.value)/100*audio.duration;};
  audio.onended=()=>playAt(currentIndex+1);

  function modal(show){$("adminModal").hidden=!show;}
  $("openAdmin").onclick=()=>modal(true); $("closeAdmin").onclick=()=>modal(false);
  $("adminModal").addEventListener("click",e=>{if(e.target===$("adminModal"))modal(false);});
  async function checkAdmin() {
    if (!client) throw new Error("Connect Supabase in config.js first.");
    const {data:{user},error:authErr}=await client.auth.getUser();
    if(authErr||!user) throw new Error("Please sign in again.");
    const {data,error}=await client.from("admin_users").select("role").eq("user_id",user.id).maybeSingle();
    if(error||!data) { await client.auth.signOut(); throw new Error("This account is not on the authorized administrator list."); }
    isAdmin=true; $("loginPanel").hidden=true; $("dashboardPanel").hidden=false; await loadAdminTracks();
  }
  $("loginForm").onsubmit=async e=>{
    e.preventDefault(); $("loginMessage").textContent="Signing in…";
    if(!client){$("loginMessage").textContent="Add your Supabase URL and publishable key to config.js first.";return;}
    const {error}=await client.auth.signInWithPassword({email:$("adminEmail").value,password:$("adminPassword").value});
    if(error){$("loginMessage").textContent=error.message;return;}
    try{await checkAdmin();}catch(err){$("loginMessage").textContent=err.message;}
  };
  async function loadAdminTracks(){
    const {data,error}=await client.from("music_tracks").select("*").order("created_at",{ascending:false});
    if(error){$("adminTrackList").textContent=error.message;return;}
    $("adminTrackList").innerHTML=(data||[]).map(t=>`<div class="admin-track-row"><span>${safe(t.title)} · ${t.is_published?"Published":"Draft"}</span><button data-delete="${safe(t.id)}">Delete</button></div>`).join("")||"No tracks uploaded yet.";
  }
  $("adminTrackList").addEventListener("click",async e=>{
    const b=e.target.closest("[data-delete]");if(!b||!confirm("Delete this track?"))return;
    const {error}=await client.from("music_tracks").delete().eq("id",b.dataset.delete);
    if(error)alert(error.message);else{await loadAdminTracks();await loadTracks();}
  });
  $("uploadForm").onsubmit=async e=>{
    e.preventDefault();$("uploadMessage").textContent="Uploading…";
    if(!isAdmin){$("uploadMessage").textContent="Administrator access is required.";return;}
    const title=$("trackTitle").value.trim(), composer=$("trackComposer").value.trim();
    const af=$("audioFile").files[0], cf=$("coverFile").files[0];
    if(!af){$("uploadMessage").textContent="Choose an audio file.";return;}
    const folder=crypto.randomUUID(), audioPath=`tracks/${folder}-${af.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;
    let coverPath=null;
    let up=await client.storage.from(cfg.storageBucket||"music").upload(audioPath,af,{upsert:false});
    if(up.error){$("uploadMessage").textContent=up.error.message;return;}
    if(cf){coverPath=`covers/${folder}-${cf.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;up=await client.storage.from(cfg.storageBucket||"music").upload(coverPath,cf,{upsert:false});if(up.error){$("uploadMessage").textContent=up.error.message;return;}}
    const {error}=await client.from("music_tracks").insert({title,composer:composer||null,duration_seconds:null,audio_path:audioPath,cover_path:coverPath,is_published:$("publishTrack").checked});
    if(error){$("uploadMessage").textContent=error.message;return;}
    $("uploadMessage").textContent="Upload complete."; $("uploadForm").reset(); await loadAdminTracks(); await loadTracks();
  };
  $("signOut").onclick=async()=>{await client.auth.signOut();isAdmin=false;$("dashboardPanel").hidden=true;$("loginPanel").hidden=false;$("loginMessage").textContent="You have signed out.";};
  if(client) loadTracks(); else loadTracks();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(err=>console.warn("Offline app setup failed",err)));
  }
})();