import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import User from "@/models/User";
import WalletTransaction from "@/models/walletTransaction";

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json(
      { error: "Only customers can view a wallet." },
      { status: 403 }
    );
  }

  await connectDB();
  const [user, transactions] = await Promise.all([
    User.findById(auth.userId).select("walletBalanceKobo").lean(),
    WalletTransaction.find({ user: auth.userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("type status amountKobo reference order description createdAt")
      .lean(),
  ]);
  if (!user) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }

  return NextResponse.json({
    balanceKobo: user.walletBalanceKobo ?? 0,
    transactions,
  });
}
