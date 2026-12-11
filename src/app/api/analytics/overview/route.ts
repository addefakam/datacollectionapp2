import { NextResponse } from 'next/server';
import { getAnalyticsOverview } from '@/lib/analytics-overview';

// GET /api/analytics/overview — cross-module insight aggregation for the
// Dhibayyuu Sub-City analytics dashboard. The heavy lifting lives in
// src/lib/analytics-overview.ts so GET /api/analytics/export can serve the
// exact same numbers as an Excel download.
export async function GET() {
  try {
    const data = await getAnalyticsOverview();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching analytics overview:', error);
    return NextResponse.json({ error: 'Failed to fetch analytics overview' }, { status: 500 });
  }
}
