import { NextResponse } from "next/server";
import { deletePosition, listPositions, normalizePosition, savePosition } from "@/lib/portfolio-db";

export const dynamic = "force-static";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Bilinmeyen hata";
}

export async function GET() {
  try {
    const positions = await listPositions();
    return NextResponse.json({ positions });
  } catch (err) {
    console.error("Portföy okunamadı:", errorMessage(err));
    return NextResponse.json({ error: "Portföy kayıtları okunamadı" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const position = normalizePosition(await request.json());
    if (!position) {
      return NextResponse.json({ error: "Geçersiz pozisyon bilgisi" }, { status: 400 });
    }
    const saved = await savePosition(position);
    return NextResponse.json({ position: saved }, { status: 201 });
  } catch (err) {
    console.error("Pozisyon kaydedilemedi:", errorMessage(err));
    return NextResponse.json({ error: "Pozisyon kaydedilemedi" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const raw = new URL(request.url).searchParams.get("symbol") ?? "";
    const symbol = raw.trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(symbol)) {
      return NextResponse.json({ error: "Geçersiz sembol" }, { status: 400 });
    }
    await deletePosition(symbol);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Pozisyon silinemedi:", errorMessage(err));
    return NextResponse.json({ error: "Pozisyon silinemedi" }, { status: 500 });
  }
}
