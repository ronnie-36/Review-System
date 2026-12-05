import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StarInput } from "../components/Stars.jsx";
import ReviewCard from "../components/ReviewCard.jsx";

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
  it("says so when the text can't be verified", () => {
    render(<MemoryRouter><ReviewCard review={{ ...review, earlier: [], contentUnavailable: true, text: undefined }} /></MemoryRouter>);
    expect(screen.getByText(/couldn't be loaded or verified/)).toBeInTheDocument();
  });
});
