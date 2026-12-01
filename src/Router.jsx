import React, { useEffect, useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import Home from "./Pages/Home/Home";
import Explore from "./Pages/Explore/Explore";
import ResumeAnalyzer from "./Pages/ResumeAnalyzer/ResumeAnalyzer";
import PaperAnalyzer from "./Pages/PaperAnalyzer/PaperAnalyzer";
import Plans from "./Pages/Plans/Plans";
import Admin from "./Pages/Admin/Admin";
import Notes from "./Pages/Notes/Notes";
import Groups from "./Pages/Groups/Groups";
import TravelAgent from "./Pages/TravelAgent/TravelAgent";
import LandingPage from "./Pages/LandingPage/LandingPage";
import Login from "./Pages/Login/Login";
import { fetchCurrentUser, hasValidAuthToken } from "./config/auth";

const AccessGate = ({ setShowLogin, title = "Sign in to continue", message = "Log in or create your account to access this protected section." }) => {
  const navigate = useNavigate();
  return (
    <div className="access-gate">
      <div className="access-gate-card">
        <h1>{title}</h1>
        <p>{message}</p>
        <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => (setShowLogin ? setShowLogin(true) : navigate("/login"))}
          >
            Open login
          </button>
          <button type="button" onClick={() => navigate("/")}>
            Back to Home
          </button>
        </div>
      </div>
    </div>
  );
};

const ProtectedRoute = ({ profile, setShowLogin, authChecking, children }) => {
  const isAuthenticated = Boolean(profile) && hasValidAuthToken();

  useEffect(() => {
    if (!authChecking && !isAuthenticated && setShowLogin) {
      setShowLogin(true);
    }
  }, [authChecking, isAuthenticated, setShowLogin]);

  if (authChecking) {
    return (
      <div className="access-gate">
        <div className="access-gate-card">
          <h1>Verifying session...</h1>
          <p>Checking authentication credentials securely.</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AccessGate setShowLogin={setShowLogin} />;
  }

  return children;
};

const AdminRoute = ({ profile, setShowLogin, authChecking, children }) => {
  const [serverAdminVerified, setServerAdminVerified] = useState(null);
  const isAuthenticated = Boolean(profile) && hasValidAuthToken();

  useEffect(() => {
    let active = true;
    const verifyAdminWithServer = async () => {
      if (!isAuthenticated) {
        if (active) setServerAdminVerified(false);
        return;
      }

      try {
        const res = await fetchCurrentUser();
        if (active) {
          setServerAdminVerified(Boolean(res?.success && res?.user?.isAdmin === true));
        }
      } catch {
        if (active) setServerAdminVerified(false);
      }
    };

    if (!authChecking) {
      verifyAdminWithServer();
    }
    return () => {
      active = false;
    };
  }, [authChecking, isAuthenticated, profile?.email]);

  useEffect(() => {
    if (!authChecking && !isAuthenticated && setShowLogin) {
      setShowLogin(true);
    }
  }, [authChecking, isAuthenticated, setShowLogin]);

  if (authChecking || (isAuthenticated && serverAdminVerified === null)) {
    return (
      <div className="access-gate">
        <div className="access-gate-card">
          <h1>Verifying admin clearance...</h1>
          <p>Validating server-side authorization token.</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AccessGate
        setShowLogin={setShowLogin}
        title="Admin Authentication Required"
        message="Please sign in with an authorized administrator account."
      />
    );
  }

  if (!serverAdminVerified) {
    return (
      <div className="access-gate">
        <div className="access-gate-card">
          <h1>Access Restricted</h1>
          <p>Administrator clearance verified by server is required for this route.</p>
        </div>
      </div>
    );
  }

  return children;
};

const Router = ({ showLogin, setShowLogin, profile, setProfile, authChecking, authVerified }) => {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Home
            showLogin={showLogin}
            setShowLogin={setShowLogin}
            profile={profile}
            setProfile={setProfile}
          />
        }
      />

      <Route
        path="/plans"
        element={<Plans profile={profile} setShowLogin={setShowLogin} />}
      />

      <Route
        path="/login"
        element={<Login setProfile={setProfile} setShowLogin={setShowLogin} />}
      />

      <Route
        path="/landing"
        element={
          <LandingPage
            setShowLogin={setShowLogin}
            setProfile={setProfile}
            profile={profile}
          />
        }
      />

      <Route
        path="/explore"
        element={
          <ProtectedRoute profile={profile} setShowLogin={setShowLogin} authChecking={authChecking}>
            <Explore
              profile={profile}
              setProfile={setProfile}
              setShowLogin={setShowLogin}
            />
          </ProtectedRoute>
        }
      />

      <Route
        path="/notes"
        element={
          <ProtectedRoute profile={profile} setShowLogin={setShowLogin} authChecking={authChecking}>
            <Notes profile={profile} setProfile={setProfile} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/groups"
        element={
          <ProtectedRoute profile={profile} setShowLogin={setShowLogin} authChecking={authChecking}>
            <Groups profile={profile} setProfile={setProfile} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/resume-analyzer"
        element={
          <ProtectedRoute profile={profile} setShowLogin={setShowLogin} authChecking={authChecking}>
            <ResumeAnalyzer />
          </ProtectedRoute>
        }
      />

      <Route
        path="/paper-analyzer"
        element={
          <ProtectedRoute profile={profile} setShowLogin={setShowLogin} authChecking={authChecking}>
            <PaperAnalyzer />
          </ProtectedRoute>
        }
      />

      {/* Travel Agent - Accessible directly via URL without disappearing */}
      <Route
        path="/travel-agent"
        element={<TravelAgent profile={profile} setShowLogin={setShowLogin} />}
      />

      <Route
        path="/admin"
        element={
          <AdminRoute
            profile={profile}
            setShowLogin={setShowLogin}
            authChecking={authChecking}
            authVerified={authVerified}
          >
            <Admin profile={profile} setProfile={setProfile} setShowLogin={setShowLogin} />
          </AdminRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export default Router;
