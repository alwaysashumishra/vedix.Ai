/**
 * Travel Controller
 * Handles backend HTTP endpoints for the AI Travel Agent feature.
 */

import { planTrip } from "../services/travel/travelManager.js";
import { analyzeRequirements } from "../services/travel/requirementAnalyzer.js";

const sanitizePrompt = (val) => (typeof val === "string" ? val.trim().slice(0, 1000) : "");

const sanitizeExplicitForm = (form) => {
  if (!form || typeof form !== "object" || Array.isArray(form)) return undefined;
  return {
    ...form,
    origin: typeof form.origin === "string" ? form.origin.trim().slice(0, 120) : undefined,
    destination: typeof form.destination === "string" ? form.destination.trim().slice(0, 120) : undefined,
    departureDate: typeof form.departureDate === "string" ? form.departureDate.trim().slice(0, 30) : undefined,
    travelers: form.travelers !== undefined ? Math.min(20, Math.max(1, Number(form.travelers) || 1)) : undefined,
    budget: form.budget !== undefined ? Math.min(10000000, Math.max(100, Number(form.budget) || 20000)) : undefined,
  };
};

// POST /api/travel/plan
export const generateTravelPlan = async (req, res) => {
  try {
    const { promptText, explicitForm, activeFilters, selectedTransportId, selectedStayId } = req.body;
    const plan = await planTrip({
      promptText: sanitizePrompt(promptText),
      explicitForm: sanitizeExplicitForm(explicitForm),
      activeFilters: activeFilters && typeof activeFilters === "object" ? activeFilters : undefined,
      selectedTransportId: typeof selectedTransportId === "string" ? selectedTransportId.slice(0, 100) : undefined,
      selectedStayId: typeof selectedStayId === "string" ? selectedStayId.slice(0, 100) : undefined,
    });
    return res.status(200).json(plan);
  } catch (error) {
    console.error("Error generating travel plan:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate travel plan",
    });
  }
};

// POST /api/travel/analyze-requirements
export const parseRequirementsOnly = async (req, res) => {
  try {
    const { promptText, explicitForm } = req.body;
    const parsed = await analyzeRequirements(sanitizePrompt(promptText), sanitizeExplicitForm(explicitForm));
    return res.status(200).json({
      success: true,
      parameters: parsed,
    });
  } catch (error) {
    console.error("Error parsing requirements:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to parse requirements",
    });
  }
};

// POST /api/travel/what-if
export const handleWhatIfScenario = async (req, res) => {
  try {
    const { scenarioType, scenarioValue, currentParams, promptText } = req.body;
    const safePrompt = sanitizePrompt(promptText);
    const modifiedParams = { ...(sanitizeExplicitForm(currentParams) || {}) };

    let explanation = "";

    if (scenarioType === "budget" || (safePrompt && safePrompt.toLowerCase().includes("budget"))) {
      const budgetMatch = safePrompt.match(/(?:₹|rs\.?|budget\s*becomes|budget\s*of)?\s*(\d[\d,]*)(?:k)?/i);
      let newBudget = Number(scenarioValue);
      if (budgetMatch && budgetMatch[1]) {
        let val = parseFloat(budgetMatch[1].replace(/,/g, ""));
        if (safePrompt.toLowerCase().includes(budgetMatch[0].toLowerCase() + "k")) val *= 1000;
        if (val > 0) newBudget = val;
      }
      if (!newBudget || newBudget <= 0) newBudget = 25000;

      modifiedParams.budget = Math.min(10000000, newBudget);
      explanation = `Recalculated travel plan with updated budget of ₹${modifiedParams.budget.toLocaleString()}. Transport and stay options re-optimized.`;
    } else if (scenarioType === "travelers" || (safePrompt && safePrompt.toLowerCase().includes("people"))) {
      const countMatch = safePrompt.match(/(\d+)\s*(?:people|travelers)/i);
      const count = Math.min(20, Math.max(1, countMatch ? parseInt(countMatch[1], 10) : Number(scenarioValue) || 5));
      modifiedParams.travelers = count;
      modifiedParams.adults = count;
      modifiedParams.roomsCount = Math.ceil(count / 2);
      explanation = `Recalculated transportation seats, ${modifiedParams.roomsCount} hotel room(s), dining budget, and activity costs for ${count} travelers.`;
    } else if (scenarioType === "arrivalTime" || (safePrompt && safePrompt.toLowerCase().includes("reach before"))) {
      modifiedParams.preferredDepartureTime = "Morning / Reach before 10 AM";
      explanation = "Filtered early morning flights, express trains, and overnight sleeper buses arriving before 10 AM.";
    } else if (scenarioType === "comfort" || (safePrompt && safePrompt.toLowerCase().includes("comfort"))) {
      modifiedParams.priority = "comfort";
      explanation = "Adjusted scoring weights to prioritize 4.5+ star luxury stays, Vande Bharat trains, and premium flights over lowest price.";
    } else {
      explanation = `Processed scenario: "${safePrompt || String(scenarioType || "").slice(0, 60)}". Re-evaluating travel plan...`;
    }

    const updatedPlan = await planTrip({
      promptText: safePrompt || `Scenario update: ${String(scenarioType || "").slice(0, 60)}`,
      explicitForm: modifiedParams,
    });

    return res.status(200).json({
      ...updatedPlan,
      scenarioExplanation: explanation,
    });
  } catch (error) {
    console.error("Error processing what-if scenario:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to process scenario",
    });
  }
};
