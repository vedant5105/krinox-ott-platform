const SUPABASE_URL = "https://lqgqoqdvvetsgvrfatdz.supabase.co";
const SUPABASE_KEY = "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

const $ = id => document.getElementById(id);

function message(text) {
  $("status").textContent = text;
}

async function checkAdmin() {
  const { data: { session }, error } = await client.auth.getSession();

  if (error) throw error;

  if (!session) {
    $("login").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
    return false;
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("is_admin")
    .eq("id", session.user.id)
    .maybeSingle();

  if (profileError) throw profileError;

  if (!profile || profile.is_admin !== true) {
    await client.auth.signOut();
    $("login").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
    throw new Error("Admin permission not found.");
  }

  $("login").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  return true;
}

async function loadOverview() {
  try {
    message("Loading live reseller information...");

    const { data: { session }, error } = await client.auth.getSession();

    if (error || !session) throw new Error("Please sign in again.");

    const response = await fetch("/api/admin/overview", {
      headers: {
        Authorization: `Bearer ${session.access_token}`
      },
      cache: "no-store"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Dashboard request failed.");
    }

    $("wallet").textContent =
      "$" + Number(data.wallet_balance).toFixed(2);

    $("totalProducts").textContent = data.total_products;
    $("availableProducts").textContent = data.available_products;
    $("outOfStock").textContent = data.out_of_stock;

    $("syncTime").textContent =
      "Last refreshed: " + new Date(data.synced_at).toLocaleString();

    message("Dashboard updated successfully.");

  } catch (error) {
    message(error.message || "Unable to load dashboard.");
  }
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  $("loginButton").disabled = true;
  message("Signing in...");

  try {
    const { error } = await client.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("password").value
    });

    if (error) throw error;

    const allowed = await checkAdmin();

    if (allowed) await loadOverview();

  } catch (error) {
    message(error.message || "Login failed.");
  } finally {
    $("loginButton").disabled = false;
  }
});

$("refreshButton").addEventListener("click", loadOverview);

$("logoutButton").addEventListener("click", async () => {
  await client.auth.signOut();
  $("dashboard").classList.add("hidden");
  $("login").classList.remove("hidden");
  message("Signed out.");
});

async function start() {
  try {
    const allowed = await checkAdmin();
    if (allowed) await loadOverview();
  } catch (error) {
    message(error.message || "Unable to verify admin.");
  }
}

start();
