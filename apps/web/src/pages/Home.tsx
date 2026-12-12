import { useRef } from "react";
import { Link } from "react-router-dom";
import { Nav } from "../components/Nav";
import { Button } from "../components/Button";
import { useAuth } from "../contexts/AuthContext";
import type { MyProfileView } from "../api/client";
// import { type SearchResult } from "../api/client"; - only the commented-out Your network panel used it
// import { assertApiGet } from "../lib/assertApiGet"; - same
// import { queryKeys } from "../lib/queryKeys"; - same
import { displayFirstNameFromEmail } from "../lib/emailDisplayName";
import { HomeIntentHero } from "../components/HomeIntentHero";
import { HomeOpportunitiesPanel } from "../components/HomeOpportunitiesPanel";
import { RequestComposer, type RequestComposerHandle } from "../components/broker/RequestComposer";
// Your network (batchmates) panel: out of the Home redesign, commented out (restore by uncommenting).
// import { HomeNetworkPanel } from "../components/HomeNetworkPanel";
// Replaced by the "Your reachouts" card (Careers style); component kept.
// import { HomeSentNotesLine } from "../components/HomeSentNotesLine";
// "Reachouts waiting for you" card: its waiting count moved into Requests for you (Home redesign).
// import { ReachoutsWaitingCard } from "../components/ReachoutsWaitingCard";
import { YourReachoutsCard } from "../components/YourReachoutsCard";
import { HomeActionTiles, type HomeTileAction } from "../components/HomeActionTiles";
import { HomeRequestsPanel } from "../components/HomeRequestsPanel";
import { HomeFeedbackLine } from "../components/HomeFeedbackLine";
// PARKED 2026-11-18 per user instruction: Getting-started checklist hidden for now.
// import { OnboardingChecklistCard } from "../components/OnboardingChecklistCard";
import "../styles/home-layout.css";
import "../styles/home-refresh.css";
import "../styles/home-redesign.css";


function displayFirstName(profile: MyProfileView, email: string | undefined): string {
  const fn = (profile.fullName ?? "").trim() || profile.fullName?.trim();
  if (fn) {
    const parts = fn.split(/\s+/);
    return parts[0] ?? fn;
  }
  return displayFirstNameFromEmail(email);
}

/* Your network panel is out of the Home redesign (2026-11-25); its dev mock is kept for a restore.
const HOME_MOCK_NETWORK_MEMBERS: SearchResult["results"] = [
  {
    id: "mock-person-1",
    fullName: "Mandeep Singh",
    departmentCode: "MET",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2025,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Software Engineer",
    headlineOrganizationName: "Razorpay",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-2",
    fullName: "Sneha Gupta",
    departmentCode: "CSE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2024,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Product Manager",
    headlineOrganizationName: "Atlassian",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-3",
    fullName: "Rohit Verma",
    departmentCode: "EE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2023,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Data Scientist",
    headlineOrganizationName: "Swiggy",
    residenceCountry: "India",
    residenceCity: "Hyderabad",
    matchReasons: [],
  },
  {
    id: "mock-person-4",
    fullName: "Ananya Das",
    departmentCode: "CHE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2022,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Consultant",
    headlineOrganizationName: "Bain & Company",
    residenceCountry: "India",
    residenceCity: "Mumbai",
    matchReasons: [],
  },
  {
    id: "mock-person-5",
    fullName: "Priya Kapoor",
    departmentCode: "ECE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2024,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Software Engineer",
    headlineOrganizationName: "Thoughtspot",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-6",
    fullName: "Arjun Mehta",
    departmentCode: "MME",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2023,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Co-founder & COO",
    headlineOrganizationName: "Northline Freight",
    residenceCountry: "India",
    residenceCity: "Gurugram",
    matchReasons: [],
  },
  {
    id: "mock-person-7",
    fullName: "Fatima Siddiqui",
    departmentCode: "PIE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2025,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Growth Analyst",
    headlineOrganizationName: "NovaCart",
    residenceCountry: "India",
    residenceCity: "Noida",
    matchReasons: [],
  },
  {
    id: "mock-person-8",
    fullName: "Karan Bose",
    departmentCode: "CSE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2025,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Software Engineer Intern",
    headlineOrganizationName: "Cred",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-9",
    fullName: "Meera Jain",
    departmentCode: "EE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2023,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Senior Engineer",
    headlineOrganizationName: "Stripe",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-10",
    fullName: "Neel Chauhan",
    departmentCode: "MET",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2022,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Staff Engineer",
    headlineOrganizationName: "Forbes Marshall",
    residenceCountry: "India",
    residenceCity: "Chennai",
    matchReasons: [],
  },
  {
    id: "mock-person-11",
    fullName: "Sana Rahman",
    departmentCode: "CHE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2021,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Process Lead",
    headlineOrganizationName: "Log9 Materials",
    residenceCountry: "India",
    residenceCity: "Pune",
    matchReasons: [],
  },
  {
    id: "mock-person-12",
    fullName: "Ritwik Sen",
    departmentCode: "CSE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2020,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Staff ML Engineer",
    headlineOrganizationName: "Meta",
    residenceCountry: "India",
    residenceCity: "Bengaluru",
    matchReasons: [],
  },
  {
    id: "mock-person-13",
    fullName: "Dia Khanna",
    departmentCode: "PIE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2024,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Product Manager",
    headlineOrganizationName: "LeapScholar",
    residenceCountry: "India",
    residenceCity: "Gurugram",
    matchReasons: [],
  },
  {
    id: "mock-person-14",
    fullName: "Nikhil Rao",
    departmentCode: "MME",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2019,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Technical Program Manager",
    headlineOrganizationName: "ArcelorIndia",
    residenceCountry: "India",
    residenceCity: "Jamshedpur",
    matchReasons: [],
  },
  {
    id: "mock-person-15",
    fullName: "Tara Nambiar",
    departmentCode: "ECE",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2022,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Hardware Engineer II",
    headlineOrganizationName: "Ola Electric",
    residenceCountry: "India",
    residenceCity: "Pune",
    matchReasons: [],
  },
  {
    id: "mock-person-16",
    fullName: "Isha Reddy",
    departmentCode: "ARCH",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2023,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Architectural Designer",
    headlineOrganizationName: "WOHA",
    residenceCountry: "Singapore",
    residenceCity: "Singapore",
    matchReasons: [],
  },
  {
    id: "mock-person-17",
    fullName: "Vivek Anand",
    departmentCode: "PHY",
    departmentName: null,
    parsedDepartmentCode: null,
    parsedDepartmentName: null,
    batchYear: 2026,
    parsedJoiningYear: null,
    degreeCode: "btech",
    degreeName: "B.Tech",
    headlineRoleTitle: "Research Associate",
    headlineOrganizationName: "Nomura",
    residenceCountry: "India",
    residenceCity: "Mumbai",
    matchReasons: [],
  },
];
*/

/**
 * Signed-in home (`/home`): the hero and ask box, four tiles that start every request, then
 * Opportunities for you (requests Alma Mater showed you because you match them) beside Requests for
 * you, Your reachouts when you have any, and a feedback line. There is no Wall (routed requests,
 * 2026-12): nothing is posted publicly. Route is protected by RequireAuth + RequireProfileComplete.
 */
export function Home() {
  const auth = useAuth();
  const composerRef = useRef<RequestComposerHandle>(null);
  const askInputRef = useRef<HTMLInputElement>(null);
  const profile = auth.status === "authenticated" ? auth.myProfile : null;

  // Your network (batch snapshot) is out of the Home redesign: its query is commented out with the panel.
  // const profileBatchYear = profile?.batchYear ?? null;
  // const profileDeptLower = (() => {
  //   const dc = profile?.departmentCode;
  //   return dc ? dc.toLowerCase() : "";
  // })();
  // const batchSnapshotEnabled = Boolean(authenticated && authPersonId && profileBatchYear != null && profileDeptLower);
  // const batchQuery = useQuery({
  //   queryKey: queryKeys.home.batchSnapshot(authPersonId ?? "", profileBatchYear ?? 0, profileDeptLower),
  //   queryFn: ({ signal }) => {
  //     const params = new URLSearchParams({ batch: String(profileBatchYear), dept: profileDeptLower, limit: "100" });
  //     return assertApiGet<SearchResult>(`/v1/search?${params.toString()}`, signal);
  //   },
  //   enabled: batchSnapshotEnabled,
  // });

  if (!profile) {
    return (
      <>
        <Nav variant="home" />
        <div style={{ padding: "4rem var(--page-x)", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
          <p className="section-headline" style={{ marginBottom: 12 }}>
            Couldn’t load your profile
          </p>
          <p className="body-text" style={{ color: "var(--ink-muted)", marginBottom: 24 }}>
            Refresh the page or try signing in again.
          </p>
          <Link to="/login">
            <Button variant="primary">Sign in</Button>
          </Link>
        </div>
      </>
    );
  }

  const firstName = displayFirstName(
    profile,
    auth.status === "authenticated" ? auth.person.institutionalEmail : undefined
  );
  const displayName = (profile.fullName ?? "").trim() || profile.fullName?.trim() || firstName;
  const handleTile = (action: HomeTileAction) => {
    if (action === "career") composerRef.current?.open({ category: "careers" });
    else if (action === "business") composerRef.current?.open({ category: "startups" });
    else if (action === "else") composerRef.current?.open({ category: "general" });
    else {
      const input = askInputRef.current;
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus({ preventScroll: true });
    }
  };

  return (
    <>
      <RequestComposer ref={composerRef} />
      <Nav variant="home" avatarName={displayName} />
      <div className="home-dashboard home-dashboard--ideal home-dashboard--premium">
        <div className="home-ideal__container home-ideal__container--stacked">
          <HomeIntentHero askInputRef={askInputRef} />
          <HomeActionTiles onAction={handleTile} />
          {/* PARKED 2026-11-18 per user instruction: Getting-started checklist hidden for now.
          <OnboardingChecklistCard /> */}
          {/* Side by side on wide screens, stacked on phones; an empty panel keeps its column. */}
          <div className="home-panels">
            <HomeOpportunitiesPanel />
            <HomeRequestsPanel />
          </div>
          <YourReachoutsCard />
          {/* Your network (batchmates): out of the Home redesign (restore with the batch query above).
          <HomeNetworkPanel
            members={useDevMocks ? HOME_MOCK_NETWORK_MEMBERS : batchMeta?.members.slice(0, 8) ?? []}
            directoryHref="/search"
            countLabel={useDevMocks ? undefined : batchMeta?.countLabel}
            inviterPersonId={authPersonId ?? null}
          /> */}
          <HomeFeedbackLine />
        </div>
      </div>
    </>
  );
}
