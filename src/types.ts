export type Bucket = {
  id: string;
  name: string;
  description: string;
  created_at: string;
};

export type Folder = {
  id: string;
  bucket_id: string;
  name: string;
  created_at: string;
};

export type StoredFile = {
  id: string;
  bucket_id: string;
  folder_id: string;
  name: string;
  extension: string;
  size: number;
  content_type: string;
  storage_path: string;
  uploaded_at: string;
  buckets?: { name: string } | null;
  folders?: { name: string } | null;
};

export type View = "dashboard" | "buckets" | "search";
