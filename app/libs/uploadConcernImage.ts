import { supabase } from "@/libs/supabaseClient";

export async function uploadConcernImage(file: File) {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please choose an image file.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Each supporting image must be 5 MB or smaller.");
  }

  const fileExtension = file.name.split(".").pop()?.toLowerCase();
  const safeExtension =
    fileExtension && /^[a-z0-9]{1,8}$/.test(fileExtension)
      ? fileExtension
      : "jpg";
  const filePath = `concerns/${crypto.randomUUID()}.${safeExtension}`;
  const { error } = await supabase.storage
    .from("package-photos")
    .upload(filePath, file, { contentType: file.type });
  if (error) {
    throw new Error(error.message);
  }

  const { data } = supabase.storage
    .from("package-photos")
    .getPublicUrl(filePath);
  return data.publicUrl;
}
