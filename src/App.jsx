import React, { useEffect, useState } from "react";
import Preloader from "./components/Preloader/Preloader";
import LoginPopUp from "./components/LoginPopUp/LoginPopUp";
import Router from "./Router";
import {
  clearAuthStorage,
  fetchCurrentUser,
  hasValidAuthToken,
} from "./config/auth";

const getStoredUser = () => {
  try {
    if (!hasValidAuthToken()) {
      clearAuthStorage();
      return null;
    }
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
};

const App = () => {
  const [loading, setLoading] = useState(() => {
    try {
      // Don't re-run preloader if already seen in current session
      if (sessionStorage.getItem("lexi_preloader_seen") === "true") {
        return false;
      }
    } catch {}
    return true;
  });

  const [showLogin, setShowLogin] = useState(false);
  const [profile, setProfile] = useState(getStoredUser);
  const [authChecking, setAuthChecking] = useState(() => hasValidAuthToken());
  const [authVerified, setAuthVerified] = useState(false);

  // Verify stored JWT with backend /api/auth/me so spoofed localStorage or revoked tokens are rejected
  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      if (!hasValidAuthToken()) {
        if (active) {
          clearAuthStorage();
          setProfile(null);
          setAuthVerified(false);
          setAuthChecking(false);
        }
        return;
      }

      try {
        const res = await fetchCurrentUser();
        if (active && res?.success && res?.user) {
          localStorage.setItem("user", JSON.stringify(res.user));
          setProfile(res.user);
          setAuthVerified(true);
        }
      } catch (err) {
        const status = err?.response?.status;
        // Clear tampered/expired/blocked session
        if (status === 401 || status === 403 || err?.message === "NO_AUTH_TOKEN") {
          clearAuthStorage();
          if (active) {
            setProfile(null);
            setAuthVerified(false);
          }
        } else {
          // Backend unreachable (e.g. local offline mode): keep non-admin UI functional, deny admin verification
          if (active) {
            setAuthVerified(false);
          }
        }
      } finally {
        if (active) {
          setAuthChecking(false);
        }
      }
    };

    verifySession();
    return () => {
      active = false;
    };
  }, []);

  // Re-verify if profile is updated after login/signup
  useEffect(() => {
    if (profile && hasValidAuthToken()) {
      setAuthVerified(true);
    } else if (!hasValidAuthToken()) {
      setAuthVerified(false);
    }
  }, [profile]);

  // Safety fallback to guarantee content always appears even if preloader is skipped or delayed
  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      setLoading(false);
    }, 2200);
    return () => clearTimeout(fallbackTimer);
  }, []);

  const handlePreloaderComplete = () => {
    try {
      sessionStorage.setItem("lexi_preloader_seen", "true");
    } catch {}
    setLoading(false);
  };

  return (
    <>
      {loading && <Preloader onComplete={handlePreloaderComplete} />}
      <div
        style={{
          visibility: loading ? "hidden" : "visible",
          height: loading ? "0" : "auto",
          overflow: loading ? "hidden" : "visible",
        }}
      >
        {showLogin && (
          <LoginPopUp setShowLogin={setShowLogin} setProfile={setProfile} />
        )}

        <Router
          showLogin={showLogin}
          setShowLogin={setShowLogin}
          profile={profile}
          setProfile={setProfile}
          authChecking={authChecking}
          authVerified={authVerified}
        />
      </div>
    </>
  );
};

export default App;
