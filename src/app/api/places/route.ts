
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";


export async function GET() {
    try {
        const places = await prisma.places.findMany({
            take: 10,
            orderBy: {
                id: "asc",
            },
        });

        return NextResponse.json({
            success: true,
            total: places.length,
            data: places,
        });
    } catch (error) {
        console.error("GET /api/places:", error);

        return NextResponse.json(
            {
                success: false,
                message: "Không thể lấy danh sách địa điểm",
            },
            { status: 500 }
        );
    }
}
