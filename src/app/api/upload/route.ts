
import { NextResponse } from "next/server";
import { auth } from "@/app/lib/auth";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 4 * 1024 * 1024; // 4MB

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

export async function POST(request: Request) {
  try {
    // Check logged-in user
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session?.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    // Check ImgBB API Key
    const apiKey = process.env.IMGBB_API_KEY;

    if (!apiKey) {
      console.error("IMGBB_API_KEY is missing!");

      return NextResponse.json(
        { error: "Image upload configuration is missing" },
        { status: 500 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No file provided" },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: "Only JPG, PNG, WebP or GIF images are allowed" },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Image must be smaller than 4MB" },
        { status: 400 }
      );
    }

    // Convert image to Base64
    const bytes = Buffer.from(await file.arrayBuffer());
    const base64Image = bytes.toString("base64");

    // Prepare ImgBB request
    const uploadData = new FormData();

    uploadData.append("image", base64Image);
    uploadData.append("name", file.name);

    // Upload to ImgBB
    const response = await fetch(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        body: uploadData,
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success || !result.data?.url) {
      console.error("ImgBB upload error:", result);

      return NextResponse.json(
        { error: "Image hosting service rejected the upload" },
        { status: 502 }
      );
    }

    // Return permanent hosted image URL
    return NextResponse.json({
      url: result.data.url,
    });
  } catch (error) {
    console.error("Image upload failed:", error);

    return NextResponse.json(
      { error: "Upload failed" },
      { status: 500 }
    );
  }
}
