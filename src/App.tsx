import { type ChangeEvent, type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { FILE_TYPES, MAX_FILE_SIZE, STORAGE_BUCKET, supabase, supabaseConfigured } from "./lib/supabase";
import type { Bucket, Folder, StoredFile, View } from "./types";

const REQUIRED_BUCKETS = [
  { name: "bucket-akademik", description: "Data mahasiswa, nilai, dan dokumen akademik.", color: "violet", icon: "A" },
  { name: "bucket-dosen", description: "Data dosen, RPS, dan materi pengajaran.", color: "blue", icon: "D" },
  { name: "bucket-materi", description: "Materi kuliah, modul, dan presentasi.", color: "green", icon: "M" },
  { name: "bucket-administrasi", description: "Surat, formulir, dan dokumen keuangan.", color: "orange", icon: "A" },
  { name: "bucket-arsip", description: "Arsip akademik, dokumen lama, dan tahun akademik.", color: "pink", icon: "R" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function fileExtension(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return extension === "jpeg" ? "jpg" : extension;
}

function storageSegment(value: string): string {
  const segment = value.trim().replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "_");
  if (!segment || segment === "." || segment === "..") return `_${segment}`;
  return segment;
}

function storagePathPrefix(bucketName: string, folderName: string): string {
  return `${storageSegment(bucketName)}/${storageSegment(folderName)}`;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [fileLayout, setFileLayout] = useState<"list" | "grid">("list");
  const [view, setView] = useState<View>("dashboard");
  const [selectedBucket, setSelectedBucket] = useState<Bucket | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<Folder | null>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<StoredFile[]>([]);
  const [bucketName, setBucketName] = useState("");
  const [bucketDescription, setBucketDescription] = useState("");
  const [folderName, setFolderName] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function ensureDriveLikeStoragePath(file: StoredFile): Promise<string | null> {
    if (!supabase || !file.buckets?.name || !file.folders?.name) {
      return `Lokasi bucket atau folder file "${file.name}" tidak dapat dibaca.`;
    }
    const prefix = storagePathPrefix(file.buckets.name, file.folders.name);
    const safeName = storageSegment(file.name);
    const currentName = file.storage_path.split("/").pop() ?? "";
    if (file.storage_path.startsWith(`${prefix}/`) && currentName.endsWith(`-${safeName}`)) return null;

    const nextPath = `${prefix}/${crypto.randomUUID()}-${safeName}`;
    const { error: moveError } = await supabase.storage.from(STORAGE_BUCKET).move(file.storage_path, nextPath);
    if (moveError) {
      return `Gagal memindahkan "${file.name}" ke folder Storage "${prefix}": ${moveError.message}`;
    }
    const { error: updateError } = await supabase
      .from("files")
      .update({ storage_path: nextPath })
      .eq("id", file.id);
    if (updateError) {
      const { error: rollbackError } = await supabase.storage.from(STORAGE_BUCKET).move(nextPath, file.storage_path);
      return rollbackError
        ? `Path metadata "${file.name}" gagal diperbarui (${updateError.message}) dan pemindahan file gagal dipulihkan (${rollbackError.message}).`
        : `Path metadata "${file.name}" gagal diperbarui: ${updateError.message}`;
    }
    file.storage_path = nextPath;
    return null;
  }

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      if (!currentSession) {
        setBuckets([]);
        setFolders([]);
        setFiles([]);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    const [bucketResult, folderResult, fileResult] = await Promise.all([
      supabase.from("buckets").select("*").order("created_at"),
      supabase.from("folders").select("*").order("name"),
      supabase
        .from("files")
        .select("*, buckets(name), folders(name)")
        .order("uploaded_at", { ascending: false }),
    ]);
    const failure = bucketResult.error ?? folderResult.error ?? fileResult.error;
    if (failure) {
      setLoading(false);
      setError(failure.message);
      return;
    }
    setBuckets(bucketResult.data ?? []);
    setFolders(folderResult.data ?? []);
    const loadedFiles = (fileResult.data ?? []) as StoredFile[];
    let storageMigrationError = "";
    for (const file of loadedFiles) {
      const migrationError = await ensureDriveLikeStoragePath(file);
      if (migrationError && !storageMigrationError) storageMigrationError = migrationError;
    }
    setLoading(false);
    setFiles(loadedFiles);
    if (storageMigrationError) setError(storageMigrationError);
  }, []);

  useEffect(() => {
    if (session) void loadWorkspace();
  }, [session, loadWorkspace]);

  const foldersForBucket = useMemo(
    () => folders.filter((folder) => folder.bucket_id === selectedBucket?.id),
    [folders, selectedBucket],
  );
  const filesForFolder = useMemo(
    () => files.filter((file) => file.folder_id === selectedFolder?.id),
    [files, selectedFolder],
  );
  const totalSize = useMemo(() => files.reduce((total, file) => total + Number(file.size), 0), [files]);

  function showMessage(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }

  async function signIn(event: ChangeEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setAuthError("");
    setAuthMessage("");
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (signInError) setAuthError(signInError.message);
  }

  async function signUp(event: ChangeEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    if (password !== confirmPassword) {
      setAuthError("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    setBusy(true);
    setAuthError("");
    setAuthMessage("");
    const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (signUpError) {
      setAuthError(signUpError.message);
    } else if (!data.session) {
      setAuthMessage("Pendaftaran berhasil. Periksa email untuk konfirmasi, lalu masuk.");
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
    else {
      setSelectedBucket(null);
      setSelectedFolder(null);
      setView("dashboard");
      showMessage("Anda telah keluar.");
    }
  }

  async function createBucket(event: ChangeEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const name = bucketName.trim();
    if (!name) {
      setError("Nama bucket tidak boleh kosong.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: insertError } = await supabase.from("buckets").insert({
      name,
      description: bucketDescription.trim(),
    });
    setBusy(false);
    if (insertError) {
      setError(insertError.code === "23505" ? "Nama bucket tersebut sudah digunakan." : insertError.message);
      return;
    }
    setBucketName("");
    setBucketDescription("");
    showMessage("Bucket berhasil dibuat.");
    await loadWorkspace();
  }

  async function editBucket(bucket: Bucket) {
    if (!supabase) return;
    const enteredName = window.prompt("Nama bucket", bucket.name);
    if (enteredName === null) return;
    const name = enteredName.trim();
    if (!name) {
      setError("Nama bucket tidak boleh kosong.");
      return;
    }
    const description = window.prompt("Deskripsi bucket", bucket.description);
    if (description === null) return;
    setBusy(true);
    setError("");
    const { error: updateError } = await supabase
      .from("buckets")
      .update({ name, description: description.trim() })
      .eq("id", bucket.id);
    setBusy(false);
    if (updateError) {
      setError(updateError.code === "23505" ? "Nama bucket tersebut sudah digunakan." : updateError.message);
      return;
    }
    if (selectedBucket?.id === bucket.id) {
      setSelectedBucket({ ...selectedBucket, name, description: description.trim() });
    }
    showMessage("Bucket berhasil diperbarui.");
    await loadWorkspace();
  }

  async function createFolder(event: ChangeEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !selectedBucket) return;
    const name = folderName.trim();
    if (!name) {
      setError("Nama folder tidak boleh kosong.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: insertError } = await supabase.from("folders").insert({ bucket_id: selectedBucket.id, name });
    setBusy(false);
    if (insertError) {
      setError(insertError.code === "23505" ? "Folder dengan nama tersebut sudah ada." : insertError.message);
      return;
    }
    setFolderName("");
    showMessage("Folder berhasil dibuat.");
    await loadWorkspace();
  }

  async function editFolder(folder: Folder) {
    if (!supabase) return;
    const enteredName = window.prompt("Nama folder", folder.name);
    if (enteredName === null) return;
    const name = enteredName.trim();
    if (!name) {
      setError("Nama folder tidak boleh kosong.");
      return;
    }
    setBusy(true);
    setError("");
    const { error: updateError } = await supabase
      .from("folders")
      .update({ name })
      .eq("id", folder.id);
    setBusy(false);
    if (updateError) {
      setError(updateError.code === "23505" ? "Folder dengan nama tersebut sudah ada." : updateError.message);
      return;
    }
    if (selectedFolder?.id === folder.id) setSelectedFolder({ ...selectedFolder, name });
    showMessage("Folder berhasil diperbarui.");
    await loadWorkspace();
  }

  async function removeBucket(bucket: Bucket) {
    if (!supabase) return;
    const confirmed = window.confirm(`Hapus ${bucket.name}? Semua folder dan file di dalam bucket ini juga akan dihapus permanen.`);
    if (!confirmed) return;
    const bucketFiles = files.filter((file) => file.bucket_id === bucket.id);
    setBusy(true);
    setError("");
    if (bucketFiles.length > 0) {
      const { error: storageError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove(bucketFiles.map((file) => file.storage_path));
      if (storageError) {
        setBusy(false);
        setError(`Gagal menghapus objek Storage: ${storageError.message}`);
        return;
      }
    }
    const { error: deleteError } = await supabase.from("buckets").delete().eq("id", bucket.id);
    setBusy(false);
    if (deleteError) {
      setError(`Objek Storage telah dihapus, tetapi metadata bucket gagal dihapus: ${deleteError.message}`);
      return;
    }
    if (selectedBucket?.id === bucket.id) {
      setSelectedBucket(null);
      setSelectedFolder(null);
    }
    showMessage("Bucket dan seluruh isinya berhasil dihapus.");
    await loadWorkspace();
  }

  async function removeFolder(folder: Folder) {
    if (!supabase) return;
    if (!window.confirm(`Hapus folder "${folder.name}" beserta seluruh file di dalamnya?`)) return;
    const folderFiles = files.filter((file) => file.folder_id === folder.id);
    setBusy(true);
    setError("");
    if (folderFiles.length > 0) {
      const { error: storageError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove(folderFiles.map((file) => file.storage_path));
      if (storageError) {
        setBusy(false);
        setError(`Gagal menghapus objek Storage: ${storageError.message}`);
        return;
      }
    }
    const { error: deleteError } = await supabase.from("folders").delete().eq("id", folder.id);
    setBusy(false);
    if (deleteError) {
      setError(`Objek Storage telah dihapus, tetapi metadata folder gagal dihapus: ${deleteError.message}`);
      return;
    }
    if (selectedFolder?.id === folder.id) setSelectedFolder(null);
    showMessage("Folder berhasil dihapus.");
    await loadWorkspace();
  }

  async function uploadFiles(incomingFiles: FileList | File[]) {
    if (!supabase || !selectedBucket || !selectedFolder || incomingFiles.length === 0) return;
    const candidates = Array.from(incomingFiles);
    const invalid = candidates.filter((file) => !FILE_TYPES[fileExtension(file.name)] || file.size > MAX_FILE_SIZE);
    if (invalid.length > 0) {
      setError(`File ditolak: ${invalid.map((file) => file.name).join(", ")}. Gunakan PDF, DOCX, XLSX, atau JPG, maksimal 25 MB per file.`);
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setBusy(true);
    setError("");
    let uploadedCount = 0;
    for (const file of candidates) {
      const extension = fileExtension(file.name);
      const type = FILE_TYPES[extension];
      const storagePath = `${storagePathPrefix(selectedBucket.name, selectedFolder.name)}/${crypto.randomUUID()}-${storageSegment(file.name)}`;
      const { error: storageError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, file, { contentType: type.contentType, upsert: false });
      if (storageError) {
        setBusy(false);
        if (uploadedCount > 0) await loadWorkspace();
        setError(`Upload ${file.name} gagal: ${storageError.message}${uploadedCount > 0 ? ` ${uploadedCount} file sebelumnya berhasil diunggah.` : ""}`);
        return;
      }
      const { error: metadataError } = await supabase.from("files").insert({
        bucket_id: selectedBucket.id,
        folder_id: selectedFolder.id,
        name: file.name,
        extension,
        size: file.size,
        content_type: type.contentType,
        storage_path: storagePath,
      });
      if (metadataError) {
        const { error: cleanupError } = await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
        setBusy(false);
        if (uploadedCount > 0) await loadWorkspace();
        setError(
          cleanupError
            ? `Metadata gagal disimpan (${metadataError.message}) dan file ${file.name} gagal dibersihkan (${cleanupError.message}).`
            : `Metadata file ${file.name} gagal disimpan: ${metadataError.message}${uploadedCount > 0 ? ` ${uploadedCount} file sebelumnya berhasil diunggah.` : ""}`,
        );
        return;
      }
      uploadedCount += 1;
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
    showMessage(`${candidates.length} file berhasil diunggah.`);
    await loadWorkspace();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) await uploadFiles(event.target.files);
  }

  async function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    await uploadFiles(event.dataTransfer.files);
  }

  async function downloadFile(file: StoredFile) {
    if (!supabase) return;
    setError("");
    const { data, error: downloadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(file.storage_path, 60, { download: file.name });
    if (downloadError) {
      setError(`Gagal menyiapkan unduhan: ${downloadError.message}`);
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function editFile(file: StoredFile) {
    if (!supabase) return;
    const enteredName = window.prompt("Nama file (termasuk ekstensi)", file.name);
    if (enteredName === null) return;
    const name = enteredName.trim();
    if (!name) {
      setError("Nama file tidak boleh kosong.");
      return;
    }
    if (fileExtension(name) !== file.extension) {
      setError(`Ekstensi file harus tetap .${file.extension}.`);
      return;
    }
    setBusy(true);
    setError("");
    const { error: updateError } = await supabase
      .from("files")
      .update({ name })
      .eq("id", file.id);
    setBusy(false);
    if (updateError) {
      setError(`Nama file gagal diperbarui: ${updateError.message}`);
      return;
    }
    showMessage("Nama file berhasil diperbarui.");
    await loadWorkspace();
  }

  async function removeFile(file: StoredFile) {
    if (!supabase || !window.confirm(`Hapus file "${file.name}" secara permanen?`)) return;
    setBusy(true);
    setError("");
    const { error: storageError } = await supabase.storage.from(STORAGE_BUCKET).remove([file.storage_path]);
    if (storageError) {
      setBusy(false);
      setError(`Gagal menghapus file di Storage: ${storageError.message}`);
      return;
    }
    const { error: deleteError } = await supabase.from("files").delete().eq("id", file.id);
    setBusy(false);
    if (deleteError) {
      setError(`Objek Storage telah dihapus, tetapi metadata file gagal dihapus: ${deleteError.message}`);
      return;
    }
    showMessage("File berhasil dihapus.");
    await loadWorkspace();
  }

  async function searchFiles(event: ChangeEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const keyword = search.trim();
    if (!keyword) {
      setSearchResults([]);
      setError("Masukkan kata kunci nama file.");
      return;
    }
    setBusy(true);
    setError("");
    const { data, error: searchError } = await supabase
      .from("files")
      .select("*, buckets(name), folders(name)")
      .ilike("name", `%${keyword.replace(/[%_]/g, "\\$&")}%`)
      .order("uploaded_at", { ascending: false });
    setBusy(false);
    if (searchError) {
      setError(`Pencarian gagal: ${searchError.message}`);
      return;
    }
    setSearchResults((data ?? []) as StoredFile[]);
  }

  function openBucket(bucket: Bucket) {
    setSelectedBucket(bucket);
    setSelectedFolder(null);
    setView("buckets");
    setError("");
  }

  function openFolder(folder: Folder) {
    setSelectedFolder(folder);
    setError("");
  }

  if (!supabaseConfigured || !supabase) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <div className="brand-mark">E</div>
          <span className="eyebrow">PENYIMPANAN DOKUMEN KAMPUS</span>
          <h1>Hubungkan Supabase untuk memulai</h1>
          <p>Tambahkan URL project dan publishable/anon key Supabase di file <code>.env.local</code>, lalu jalankan ulang aplikasi.</p>
          <pre>VITE_SUPABASE_URL=https://project-id.supabase.co{"\n"}VITE_SUPABASE_ANON_KEY=your-publishable-key</pre>
          <p className="muted">Jalankan migration <code>supabase/migrations/202612110001_initial_schema.sql</code> sebelum masuk.</p>
        </div>
      </main>
    );
  }

  if (authLoading) {
    return <main className="setup-screen"><div className="loading-card"><span className="spinner" />Memeriksa sesi admin...</div></main>;
  }

  if (!session) {
    return (
      <main className="login-screen">
        <div className="login-visual">
          <div className="login-brand"><span className="brand-mark">E</span><strong>EduCloud<span> Storage</span></strong></div>
          <div className="login-message">
            <span className="eyebrow">RUANG DOKUMEN KAMPUS</span>
            <h1>Semua dokumen.<br />Satu tempat.</h1>
            <p>Kelola dokumen pendidikan dengan lebih teratur, aman, dan mudah ditemukan.</p>
            <div className="login-pills"><span>● Penyimpanan privat</span><span>● Akses terkontrol</span></div>
          </div>
          <div className="visual-decoration"><div /><div /><div /></div>
          <span className="login-footer">EDUCLOUD STORAGE · CLOUD COMPUTING</span>
        </div>
        <div className="login-panel">
          <form className="login-form" onSubmit={authMode === "signin" ? signIn : signUp}>
            <span className="eyebrow">{authMode === "signin" ? "SELAMAT DATANG KEMBALI" : "BUAT AKUN BARU"}</span>
            <h2>{authMode === "signin" ? "Masuk ke akun" : "Daftar akun"}</h2>
            <p>{authMode === "signin" ? "Masuk menggunakan email dan kata sandi Anda." : "Daftar menggunakan email yang aktif dan kata sandi."}</p>
            {authError && <div className="alert error" role="alert">{authError}</div>}
            {error && <div className="alert error" role="alert">{error}</div>}
            {authMessage && <div className="alert success" role="status">{authMessage}</div>}
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" placeholder="admin@kampus.ac.id" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <label htmlFor="password">Kata sandi</label>
            <input id="password" type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} placeholder="Masukkan kata sandi" value={password} onChange={(event) => setPassword(event.target.value)} minLength={authMode === "signup" ? 6 : undefined} required />
            {authMode === "signup" && (
              <>
                <label htmlFor="confirm-password">Konfirmasi kata sandi</label>
                <input id="confirm-password" type="password" autoComplete="new-password" placeholder="Ulangi kata sandi" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={6} required />
              </>
            )}
            <button className="button primary login-button" type="submit" disabled={busy}>{busy ? "Memproses..." : authMode === "signin" ? "Masuk ke dashboard" : "Buat akun"}<span>→</span></button>
            <button className="login-switch" type="button" onClick={() => {
              setAuthMode(authMode === "signin" ? "signup" : "signin");
              setAuthError("");
              setAuthMessage("");
            }}>
              {authMode === "signin" ? "Belum punya akun? Daftar" : "Sudah punya akun? Masuk"}
            </button>
            <div className="login-note"><span>↗</span><span>Setiap akun terdaftar memiliki akses admin penuh untuk mengelola semua bucket dan file.</span></div>
          </form>
        </div>
      </main>
    );
  }

  const pageTitle = view === "search" ? "Pencarian file" : view === "buckets" ? selectedFolder?.name ?? selectedBucket?.name ?? "Bucket storage" : "Dashboard";
  const pageSubtitle = view === "search" ? "Temukan dokumen di seluruh penyimpanan." : view === "buckets" ? selectedFolder ? `Folder di ${selectedBucket?.name}` : "Jelajahi bucket dan folder dokumen." : "Ringkasan penyimpanan dokumen institusi.";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand"><span className="brand-mark">E</span><span>EduCloud<small>STORAGE</small></span></div>
        <div className="side-label">MENU UTAMA</div>
        <button className={`nav-link ${view === "dashboard" ? "active" : ""}`} onClick={() => { setView("dashboard"); setSelectedBucket(null); setSelectedFolder(null); }}><span className="nav-icon">◫</span>Dashboard</button>
        <button className={`nav-link ${view === "buckets" ? "active" : ""}`} onClick={() => { setView("buckets"); setSelectedBucket(null); setSelectedFolder(null); }}><span className="nav-icon">▤</span>Bucket storage</button>
        <button className={`nav-link ${view === "search" ? "active" : ""}`} onClick={() => { setView("search"); setSelectedBucket(null); setSelectedFolder(null); }}><span className="nav-icon">⌕</span>Pencarian file</button>
        <div className="sidebar-buckets">
          <div className="side-label">BUCKET ANDA <span>{buckets.length}</span></div>
          {buckets.map((bucket) => {
            const details = REQUIRED_BUCKETS.find((item) => item.name === bucket.name);
            return <button className="side-bucket" key={bucket.id} onClick={() => openBucket(bucket)}><span className={`mini-folder ${details?.color ?? "blue"}`}>▰</span><span>{bucket.name}</span></button>;
          })}
        </div>
        <div className="sidebar-bottom">
          <div className="storage-mini"><div className="storage-mini-head"><span>Penyimpanan</span><span>{formatBytes(totalSize)}</span></div><div className="storage-track"><span style={{ width: `${Math.min((totalSize / (1024 * 1024 * 1024)) * 100, 100)}%` }} /></div><small>Penggunaan terdata · maks. 25 MB/file</small></div>
          <div className="profile"><div className="avatar">{session.user.email?.[0]?.toUpperCase() ?? "A"}</div><div className="profile-text"><strong>Administrator</strong><small>{session.user.email}</small></div><button className="icon-button signout" title="Keluar" onClick={() => void signOut()}>↪</button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>EduCloud</span><b>/</b><strong>{pageTitle}</strong></div>
          <div className="topbar-right">
            <form className="quick-search" onSubmit={(event) => { event.preventDefault(); setView("search"); setSelectedBucket(null); setSelectedFolder(null); void searchFiles(event); }}>
              <span>⌕</span><input aria-label="Cari file" placeholder="Cari nama file..." value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>↵</kbd>
            </form>
            <div className="top-avatar" title={session.user.email}>{session.user.email?.[0]?.toUpperCase() ?? "A"}</div>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div><span className="eyebrow">RUANG KERJA ADMIN</span><h1>{pageTitle}</h1><p>{pageSubtitle}</p></div>
            {view !== "search" && <button className="button primary" onClick={() => { setView("buckets"); setSelectedBucket(null); setSelectedFolder(null); document.getElementById("new-bucket")?.focus(); }}>＋ Buat bucket</button>}
          </div>
          {error && <div className="alert error" role="alert"><span>!</span>{error}<button onClick={() => setError("")} aria-label="Tutup">×</button></div>}
          {loading && <div className="loading-inline"><span className="spinner" />Memuat data penyimpanan...</div>}

          {view === "dashboard" && (
            <>
              <section className="stats-grid">
                <article className="stat-card"><div className="stat-icon violet">▤</div><div><span>Total bucket</span><strong>{buckets.length.toString().padStart(2, "0")}</strong><small><i className="status-dot" />Aktif di penyimpanan</small></div><span className="stat-watermark">▤</span></article>
                <article className="stat-card"><div className="stat-icon blue">▧</div><div><span>Total folder</span><strong>{folders.length.toString().padStart(2, "0")}</strong><small>Terorganisasi dalam bucket</small></div><span className="stat-watermark">▧</span></article>
                <article className="stat-card"><div className="stat-icon green">▣</div><div><span>Total file</span><strong>{files.length.toString().padStart(2, "0")}</strong><small>Dokumen tersimpan</small></div><span className="stat-watermark">▣</span></article>
                <article className="stat-card"><div className="stat-icon orange">◴</div><div><span>Kapasitas terpakai</span><strong className="size-value">{formatBytes(totalSize)}</strong><small>Ukuran seluruh file</small></div><span className="stat-watermark">◴</span></article>
              </section>

              <section className="section-block">
                <div className="section-heading"><div><h2>Bucket penyimpanan</h2><p>Ruang khusus untuk setiap kategori dokumen.</p></div><button className="text-button" onClick={() => { setView("buckets"); setSelectedBucket(null); setSelectedFolder(null); }}>Lihat semua <span>→</span></button></div>
                <div className="bucket-grid">
                  {buckets.map((bucket) => {
                    const details = REQUIRED_BUCKETS.find((item) => item.name === bucket.name) ?? { color: "blue", icon: "B" };
                    const bucketFiles = files.filter((file) => file.bucket_id === bucket.id);
                    return <article className="bucket-card" key={bucket.id} onClick={() => openBucket(bucket)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") openBucket(bucket); }}>
                      <div className="bucket-card-top"><div className={`bucket-icon ${details.color}`}>{details.icon}</div><div className="card-actions"><button className="icon-button" title={`Edit ${bucket.name}`} aria-label={`Edit ${bucket.name}`} disabled={busy} onClick={(event) => { event.stopPropagation(); void editBucket(bucket); }}>✎</button><button className="icon-button" title={`Hapus ${bucket.name}`} aria-label={`Hapus ${bucket.name}`} disabled={busy} onClick={(event) => { event.stopPropagation(); void removeBucket(bucket); }}>×</button></div></div>
                      <h3>{bucket.name}</h3><p>{bucket.description}</p>
                      <div className="bucket-meta"><span><b>{folders.filter((folder) => folder.bucket_id === bucket.id).length}</b> folder</span><span><b>{bucketFiles.length}</b> file</span><span>{formatBytes(bucketFiles.reduce((sum, file) => sum + Number(file.size), 0))}</span></div>
                      <div className="bucket-card-footer"><span><i className="status-dot" /> Bucket aktif</span><span className="arrow-circle">→</span></div>
                    </article>;
                  })}
                  {!loading && buckets.length === 0 && <div className="empty-state">Belum ada bucket. Buat bucket pertama untuk mulai menyimpan dokumen.</div>}
                  <button className="add-bucket-card" onClick={() => { setView("buckets"); setSelectedBucket(null); setSelectedFolder(null); document.getElementById("new-bucket")?.focus(); }}><span>＋</span><strong>Buat bucket baru</strong><small>Tambahkan ruang penyimpanan</small></button>
                </div>
              </section>

              <section className="section-block recent-section">
                <div className="section-heading"><div><h2>File terbaru</h2><p>Dokumen yang terakhir ditambahkan.</p></div><button className="text-button" onClick={() => { setView("search"); setSearch(""); }}>Cari file <span>→</span></button></div>
                <FileTable files={files.slice(0, 5)} onDownload={downloadFile} onRename={editFile} onDelete={removeFile} busy={busy} />
              </section>
            </>
          )}

          {view === "buckets" && !selectedBucket && (
            <div className="manage-layout">
              <section className="section-block"><div className="section-heading"><div><h2>Semua bucket</h2><p>{buckets.length} bucket tersedia di ruang kerja ini.</p></div></div>
                <div className="bucket-grid">
                  {buckets.map((bucket) => {
                    const details = REQUIRED_BUCKETS.find((item) => item.name === bucket.name) ?? { color: "blue", icon: "B" };
                    return <article className="bucket-card" key={bucket.id} onClick={() => openBucket(bucket)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") openBucket(bucket); }}><div className="bucket-card-top"><div className={`bucket-icon ${details.color}`}>{details.icon}</div><div className="card-actions"><button className="icon-button" title={`Edit ${bucket.name}`} aria-label={`Edit ${bucket.name}`} disabled={busy} onClick={(event) => { event.stopPropagation(); void editBucket(bucket); }}>✎</button><button className="icon-button" title={`Hapus ${bucket.name}`} aria-label={`Hapus ${bucket.name}`} disabled={busy} onClick={(event) => { event.stopPropagation(); void removeBucket(bucket); }}>×</button></div></div><h3>{bucket.name}</h3><p>{bucket.description}</p><div className="bucket-meta"><span><b>{folders.filter((folder) => folder.bucket_id === bucket.id).length}</b> folder</span><span><b>{files.filter((file) => file.bucket_id === bucket.id).length}</b> file</span></div><div className="bucket-card-footer"><span><i className="status-dot" /> Bucket aktif</span><span className="arrow-circle">→</span></div></article>;
                  })}
                </div>
              </section>
              <form className="create-card" onSubmit={(event) => void createBucket(event)}>
                <div className="create-card-icon">＋</div><span className="eyebrow">RUANG PENYIMPANAN</span><h2>Buat bucket baru</h2><p>Kelompokkan dokumen institusi berdasarkan kategori.</p>
                <label htmlFor="new-bucket">Nama bucket</label><input id="new-bucket" value={bucketName} onChange={(event) => setBucketName(event.target.value)} placeholder="Nama bucket bebas" required />
                <small className="field-hint">Boleh memakai huruf besar, angka, spasi, dan simbol.</small>
                <label htmlFor="bucket-description">Deskripsi</label><textarea id="bucket-description" value={bucketDescription} onChange={(event) => setBucketDescription(event.target.value)} placeholder="Fungsi penyimpanan bucket ini" rows={3} />
                <button className="button primary full-width" type="submit" disabled={busy}>Buat bucket <span>→</span></button>
              </form>
            </div>
          )}

          {view === "buckets" && selectedBucket && (
            <section className="section-block browser-section">
              <div className="browser-toolbar">
                <div className="breadcrumb-path"><button onClick={() => { setSelectedBucket(null); setSelectedFolder(null); }}>Semua bucket</button><span>/</span><button onClick={() => setSelectedFolder(null)}>{selectedBucket.name}</button>{selectedFolder && <><span>/</span><strong>{selectedFolder.name}</strong></>}</div>
                <div className="browser-actions"><button className="button secondary small" disabled={busy} onClick={() => void editBucket(selectedBucket)}>Edit bucket</button><button className="button danger-outline small" disabled={busy} onClick={() => void removeBucket(selectedBucket)}>Hapus bucket</button></div>
              </div>
              <div className="browser-heading"><div><h2>{selectedFolder ? `File dalam ${selectedFolder.name}` : "Struktur folder"}</h2><p>{selectedFolder ? "Unggah dan kelola dokumen dalam folder ini." : selectedBucket.description || "Pilih folder untuk melihat dokumen."}</p></div></div>
              {!selectedFolder && (
                <>
                  <form className="inline-create" onSubmit={(event) => void createFolder(event)}><span className="inline-icon">▰</span><input aria-label="Nama folder baru" value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="Nama folder baru..." required /><button className="button secondary" type="submit" disabled={busy}>＋ Buat folder</button></form>
                  {foldersForBucket.length > 0 ? <div className="folder-grid">{foldersForBucket.map((folder) => <article className="folder-card" key={folder.id}><button className="folder-open" onClick={() => openFolder(folder)}><span className="folder-symbol">▰</span><span><strong>{folder.name}</strong><small>{files.filter((file) => file.folder_id === folder.id).length} file · {formatBytes(files.filter((file) => file.folder_id === folder.id).reduce((sum, file) => sum + Number(file.size), 0))}</small></span><span className="folder-arrow">→</span></button><div className="folder-actions"><button className="folder-edit" aria-label={`Edit folder ${folder.name}`} title="Edit folder" disabled={busy} onClick={() => void editFolder(folder)}>✎</button><button className="folder-delete" aria-label={`Hapus folder ${folder.name}`} title="Hapus folder" disabled={busy} onClick={() => void removeFolder(folder)}>×</button></div></article>)}</div> : !loading && <div className="empty-state">Folder belum tersedia. Buat folder untuk mulai mengelola dokumen.</div>}
                </>
              )}
              {selectedFolder && (
                <section
                  className={`drive-files ${dragging ? "dragging" : ""}`}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={(event) => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                      setDragging(false);
                    }
                  }}
                  onDrop={(event) => void handleDrop(event)}
                >
                  <div className="drive-files-toolbar">
                    <div className="file-list-heading"><div><h3>Dokumen</h3><span>{filesForFolder.length} file</span></div></div>
                    <div className="drive-file-controls">
                      <span className="drop-hint">Seret file ke sini untuk mengunggah</span>
                      <button className="button primary small" type="button" onClick={() => fileInput.current?.click()} disabled={busy}>{busy ? "Mengunggah..." : "＋ Unggah file"}</button>
                      <div className="layout-switch" role="group" aria-label="Tampilan file">
                        <button className={fileLayout === "list" ? "active" : ""} type="button" aria-label="Tampilan daftar" aria-pressed={fileLayout === "list"} onClick={() => setFileLayout("list")}>☷</button>
                        <button className={fileLayout === "grid" ? "active" : ""} type="button" aria-label="Tampilan kisi" aria-pressed={fileLayout === "grid"} onClick={() => setFileLayout("grid")}>▦</button>
                      </div>
                    </div>
                  </div>
                  {fileLayout === "list"
                    ? <FileTable files={filesForFolder} onDownload={downloadFile} onRename={editFile} onDelete={removeFile} busy={busy} />
                    : <FileGrid files={filesForFolder} onDownload={downloadFile} onRename={editFile} onDelete={removeFile} busy={busy} />}
                  {dragging && <div className="drop-overlay" role="status">Lepaskan file untuk mengunggah</div>}
                  <input ref={fileInput} className="visually-hidden" type="file" accept=".pdf,.docx,.xlsx,.jpg,.jpeg" multiple onChange={(event) => void handleFileChange(event)} />
                </section>
              )}
            </section>
          )}

          {view === "search" && (
            <section className="search-page">
              <form className="search-form" onSubmit={(event) => void searchFiles(event)}><span>⌕</span><input autoFocus aria-label="Kata kunci pencarian" placeholder="Cari berdasarkan nama file..." value={search} onChange={(event) => setSearch(event.target.value)} /><button className="button primary" type="submit" disabled={busy}>Cari file</button></form>
              {searchResults.length > 0 ? <><div className="search-result-label">Menampilkan <strong>{searchResults.length} hasil</strong> untuk “{search}”</div><FileTable files={searchResults} onDownload={downloadFile} onRename={editFile} onDelete={removeFile} busy={busy} showLocation /></> : <div className="search-empty"><div className="search-empty-icon">⌕</div><h2>{search ? "Tidak ada hasil ditemukan" : "Cari dokumen Anda"}</h2><p>{search ? `Tidak ada file yang cocok dengan “${search}”. Coba kata kunci lain.` : "Masukkan nama dokumen untuk mencari di seluruh bucket."}</p></div>}
            </section>
          )}
        </div>
        <footer className="app-footer"><span>© {new Date().getFullYear()} EduCloud Storage</span><span>Ruang penyimpanan dokumen pendidikan</span></footer>
      </main>
      {notice && <div className="toast" role="status"><span>✓</span>{notice}</div>}
    </div>
  );
}

function FileTable({ files, onDownload, onRename, onDelete, busy, showLocation = false }: { files: StoredFile[]; onDownload: (file: StoredFile) => void; onRename: (file: StoredFile) => void; onDelete: (file: StoredFile) => void; busy: boolean; showLocation?: boolean }) {
  if (files.length === 0) return <div className="empty-state">Belum ada file. Unggah dokumen untuk mulai mengisi penyimpanan.</div>;
  return <div className="table-wrap"><table className="file-table"><thead><tr><th>NAMA FILE</th>{showLocation && <th>LOKASI</th>}<th>UKURAN</th><th>TANGGAL UNGGAH</th><th>AKSI</th></tr></thead><tbody>{files.map((file) => <tr key={file.id}><td><div className="file-name-cell"><span className={`file-type ${file.extension}`}>{file.extension.toUpperCase()}</span><span><strong>{file.name}</strong><small>{file.content_type}</small></span></div></td>{showLocation && <td><span className="location-cell">{file.buckets?.name ?? "—"} <span>/</span> {file.folders?.name ?? "—"}</span></td>}<td className="nowrap">{formatBytes(Number(file.size))}</td><td className="nowrap">{formatDate(file.uploaded_at)}</td><td><div className="file-actions"><button title="Ubah nama file" aria-label={`Ubah nama ${file.name}`} disabled={busy} onClick={() => onRename(file)}>✎</button><button title="Unduh file" aria-label={`Unduh ${file.name}`} onClick={() => onDownload(file)}>↓</button><button title="Hapus file" aria-label={`Hapus ${file.name}`} disabled={busy} onClick={() => onDelete(file)}>×</button></div></td></tr>)}</tbody></table></div>;
}

function FileGrid({ files, onDownload, onRename, onDelete, busy }: { files: StoredFile[]; onDownload: (file: StoredFile) => void; onRename: (file: StoredFile) => void; onDelete: (file: StoredFile) => void; busy: boolean }) {
  if (files.length === 0) return <div className="empty-state">Belum ada file. Unggah dokumen untuk mulai mengisi penyimpanan.</div>;
  return (
    <div className="file-grid">
      {files.map((file) => (
        <article className="file-card" key={file.id}>
          <div className="file-card-preview"><span className={`file-type ${file.extension}`}>{file.extension.toUpperCase()}</span></div>
          <div className="file-card-details">
            <strong title={file.name}>{file.name}</strong>
            <small>{formatBytes(Number(file.size))} · {formatDate(file.uploaded_at)}</small>
            <div className="file-actions">
              <button title="Ubah nama file" aria-label={`Ubah nama ${file.name}`} disabled={busy} onClick={() => onRename(file)}>✎</button>
              <button title="Unduh file" aria-label={`Unduh ${file.name}`} onClick={() => onDownload(file)}>↓</button>
              <button title="Hapus file" aria-label={`Hapus ${file.name}`} disabled={busy} onClick={() => onDelete(file)}>×</button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export default App;
