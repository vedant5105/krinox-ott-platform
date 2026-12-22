

export async function onRequestPost({ request, env }) {
  try {
    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Login required." }, { status: 401 });

    const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${token}`
      }
    });

    if (!auth.ok) return Response.json({ error: "Invalid session." }, { status: 401 });

    const user = await auth.json();

    const profileRes = await fetch(
      `${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=is_admin`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
        }
      }
    );

    if (!profileRes.ok) return Response.json({ error: "Admin check failed." }, { status: 403 });

    const profiles = await profileRes.json();
    if (profiles[0]?.is_admin !== true) {
      return Response.json({ error: "Admin access denied." }, { status: 403 });
    }

    const body = await request.json();
    const markup = Number(body.markup_percent);

    if (!Number.isFinite(markup) || markup < 0 || markup > 100) {
      return Response.json({ error: "Markup must be between 0 and 100." }, { status: 400 });
    }

    const update = await fetch(
      `${env.SUPABASE_URL}/rest/v1/store_settings?id=eq.true`,
      {
        method: "PATCH",
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=representation"
        },
        body: JSON.stringify({
          markup_percent: markup,
          updated_at: new Date().toISOString()
        })
      }
    );

    if (!update.ok) {
      return Response.json({ error: "Could not save markup." }, { status: 500 });
    }

    return Response.json({ success: true, markup_percent: markup });

  } catch {
    return Response.json({ error: "Settings update failed." }, { status: 500 });
  }
}
