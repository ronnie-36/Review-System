import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StarInput } from "../components/Stars.jsx";
import ReviewCard from "../components/ReviewCard.jsx";

afterEach(cleanup);
const ME = "MyAuthor1111111111111111111111111111111111";
vi.mock("../lib/session.jsx", () => ({ useAuth: () => ({ signedIn: true, needsPhone: false, user: { authorAddress: ME } }) }));

describe("StarInput", () => {
  it("is a labelled radio group", () => {
    const onChange = vi.fn();
    render(<StarInput value={3} onChange={onChange} />);
    expect(screen.getByRole("radio", { name: /3 stars: Okay/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /5 stars/ }));
    expect(onChange).toHaveBeenCalledWith(5);
  });
});

describe("ReviewCard", () => {
  const review = {
    reviewID: "Kxtz1111111111111111111111111111118mEL",
    rating: 4, time: "2026-12-03T10:00:00Z", text: "Quick service.", current: true,
    images: [], videos: [], audios: [],
    earlier: [{ reviewID: "Old1", rating: 2, time: "2026-10-01T10:00:00Z", text: "Slow.", images: [], videos: [], audios: [] }],
  };
  it("shows the on-chain proof and folds earlier reviews", () => {
    render(<MemoryRouter><ReviewCard review={review} /></MemoryRouter>);
    expect(screen.getByText("RECORDED ON-CHAIN")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /View proof/ })[0]).toHaveAttribute("href", expect.stringContaining(review.reviewID));
    expect(screen.getByText("Earlier review by the same person")).toBeInTheDocument();
  });
  it("has a Report button, except on your own reviews", () => {
    const { unmount } = render(<MemoryRouter><ReviewCard review={{ ...review, earlier: [] }} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Report" })).toBeInTheDocument();
    unmount();
    render(<MemoryRouter><ReviewCard review={{ ...review, earlier: [] }} place mine /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
    cleanup();
    render(<MemoryRouter><ReviewCard review={{ ...review, earlier: [], author: ME }} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
  });
  it("shows a hidden review as a placeholder with the reason, keeping the rating and proof", () => {
    const hidden = { ...review, earlier: [], text: "", hidden: { reason: "personal", label: "Shares someone's personal details", at: "2026-12-04T10:00:00Z" } };
    render(<MemoryRouter><ReviewCard review={hidden} /></MemoryRouter>);
    expect(screen.getByText(/Hidden by Starstone: shares someone's personal details/)).toBeInTheDocument();
    expect(screen.getByLabelText("4 out of 5")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the decision" })).toHaveAttribute("href", `/moderation?review=${review.reviewID}`);
    expect(screen.getByRole("link", { name: /View proof/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
  });
  it("says so when the text can't be verified", () => {
    render(<MemoryRouter><ReviewCard review={{ ...review, earlier: [], contentUnavailable: true, text: undefined }} /></MemoryRouter>);
    expect(screen.getByText(/couldn't be loaded or verified/)).toBeInTheDocument();
  });
});
