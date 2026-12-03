import React, { useRef, useState } from "react";
import "react-dropzone-uploader/dist/styles.css";
import { Form, FormGroup, Label, Input, Button, Spinner } from "reactstrap";
import Dropzone from "react-dropzone-uploader";
import StarRatings from "react-star-ratings";
import PreviewMedia from "./PreviewMedia";
import { newIdempotencyKey, postReview, uploadMedia } from "../apiHelpers/review";
import { toast } from "react-toastify";

// Must match the backend's limits (backend/lib/validation.js).
const TEXT_MAX = 1000;
const CAPTION_MAX = 200;
const MEDIA = {
  images: { types: ["image/jpeg", "image/png", "image/webp", "image/gif"], maxMB: 10 },
  videos: { types: ["video/mp4", "video/webm"], maxMB: 50 },
  audios: { types: ["audio/mpeg", "audio/mp4", "audio/webm", "audio/ogg", "audio/wav"], maxMB: 20 },
};
const PER_KIND = 5;
const kindOf = (type) => Object.keys(MEDIA).find((k) => MEDIA[k].types.includes(type));

const emptyReview = { rating: 0, text: "", videos: [], images: [], audios: [] };

function NewReview({ org, setAddSection, setReviews }) {
  const [newReview, setNewReview] = useState(emptyReview);
  const [addReviewLoading, setAddReviewLoading] = useState(false);
  const [stage, setStage] = useState("");
  // One key per submission: a retry of the same review reuses it, so it can't be posted twice.
  const idempotencyKey = useRef(null);

  const edit = (update) => {
    idempotencyKey.current = null; // changed content = a new submission
    setNewReview(update);
  };

  const submitReview = async () => {
    const text = newReview.text.trim();
    const problems = [];
    if (newReview.rating === 0) problems.push("Please choose a star rating");
    if (!text) problems.push("Review text cannot be empty");
    if (text.length > TEXT_MAX) problems.push(`Review text can be at most ${TEXT_MAX} characters`);
    const media = [...newReview.images, ...newReview.videos, ...newReview.audios];
    if (media.some((m) => (m.caption || "").length > CAPTION_MAX)) {
      problems.push(`Captions can be at most ${CAPTION_MAX} characters`);
    }
    if (problems.length) {
      problems.forEach((p) => toast.error(p));
      return;
    }

    setAddReviewLoading(true);
    try {
      idempotencyKey.current = idempotencyKey.current || newIdempotencyKey();

      setStage(media.length ? "Uploading attachments…" : "");
      const kinds = ["images", "videos", "audios"];
      const cids = await uploadMedia(kinds.flatMap((k) => newReview[k].map((m) => m.file)));
      let i = 0;
      const withCids = Object.fromEntries(
        kinds.map((k) => [k, newReview[k].map((m) => ({ cid: cids[i++], caption: (m.caption || "").trim() }))])
      );

      setStage("Saving your review…");
      const response = await postReview(
        { org: org.orgID, rating: newReview.rating, text, ...withCids },
        idempotencyKey.current
      );
      if (response.status !== "success") {
        toast.error(response.message || "Unable to add the review");
        return;
      }
      idempotencyKey.current = null;
      setNewReview(emptyReview);
      toast.success("Review added. It's now permanently recorded.");
      setReviews(null); // reload the list from the server
      setAddSection(false);
    } catch (err) {
      toast.error(err.message || "Unable to add the review");
    } finally {
      setStage("");
      setAddReviewLoading(false);
    }
  };

  const handleChangeStatus = ({ meta, file }, status) => {
    const kind = kindOf(file.type);
    if (!kind) return;
    if (status === "done") {
      if (file.size > MEDIA[kind].maxMB * 1024 * 1024) {
        toast.error(`${file.name} is larger than ${MEDIA[kind].maxMB} MB`);
        return;
      }
      if (newReview[kind].length >= PER_KIND) {
        toast.error(`At most ${PER_KIND} ${kind} per review`);
        return;
      }
      const newFile = { id: meta.id, meta, file, caption: "" };
      edit((old) => ({ ...old, [kind]: [...old[kind], newFile] }));
    } else if (status === "removed") {
      edit((old) => ({ ...old, [kind]: old[kind].filter((value) => value.id !== meta.id) }));
    }
  };

  const remaining = TEXT_MAX - newReview.text.length;

  return (
    <div className="w-75 pt-3">
      <Form className="newReviewSection p-3" onSubmit={(e) => e.preventDefault()}>
        <FormGroup className="d-flex flex-column">
          <Label for="rating" className="fw-bold">
            Rating
          </Label>
          <StarRatings
            rating={newReview.rating}
            starRatedColor="rgb(253,204,13)"
            changeRating={(newRating) => edit((prev) => ({ ...prev, rating: newRating }))}
            starDimension="2rem"
            numberOfStars={5}
            id="rating"
          />
        </FormGroup>
        <FormGroup>
          <Label className="fw-bold" for="newReviewText">
            Review
          </Label>
          <Input
            id="newReviewText"
            value={newReview.text}
            maxLength={TEXT_MAX}
            onChange={(e) => {
              const text = e.target.value;
              edit((prev) => ({ ...prev, text }));
            }}
            type="textarea"
            rows={5}
          />
          <small className={remaining < 50 ? "text-danger" : "text-muted"}>{remaining} characters left</small>
        </FormGroup>
        <FormGroup>
          <Label className="fw-bold" for="dropzone">
            Add photos, videos or audio (up to {PER_KIND} of each)
          </Label>
          <Dropzone
            id="dropzone"
            onChangeStatus={handleChangeStatus}
            PreviewComponent={(props) =>
              PreviewMedia({ ...props, newReview, setNewReview: edit })
            }
            accept={Object.values(MEDIA).flatMap((m) => m.types).join(",")}
            maxFiles={PER_KIND * 3}
            inputContent={(_, extra) =>
              extra.reject ? "Images (JPEG, PNG, WebP, GIF), MP4/WebM video or audio only" : "Add attachments"
            }
            inputWithFilesContent={(_, extra) => (extra.reject ? "That file type isn't supported" : "Add files")}
            styles={{
              dropzone: { backgroundColor: "#fff", minHeight: "10rem" },
              dropzoneReject: { borderColor: "red", backgroundColor: "#DAA" },
              inputLabel: (_, extra) => (extra.reject ? { color: "red" } : {}),
            }}
          />
        </FormGroup>

        <Button disabled={addReviewLoading} onClick={submitReview} color="primary">
          {addReviewLoading ? (
            <>
              <Spinner size="sm" /> {stage || "Submitting…"}
            </>
          ) : (
            "Submit"
          )}
        </Button>
      </Form>
    </div>
  );
}

export default NewReview;
