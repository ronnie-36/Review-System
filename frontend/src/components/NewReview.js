import React, { useRef, useState } from "react";
import "react-dropzone-uploader/dist/styles.css";
import { Form, FormGroup, Label, Input, Button, Spinner } from "reactstrap";
import Dropzone from "react-dropzone-uploader";
import StarRatings from "react-star-ratings";
import PreviewMedia from "./PreviewMedia";
import { newIdempotencyKey, postReview, uploadMedia } from "../apiHelpers/review";
import { compressImage, videoDuration } from "./js/prepareMedia";
import { toast } from "react-toastify";

// Must match the backend's limits (backend/lib/validation.js).
const TEXT_MAX = 1000;
const CAPTION_MAX = 200;
// Accepted MIME spellings per kind (browsers and Pinata name some formats differently).
const MEDIA = {
  // Images are compressed before upload, so larger originals are fine; the result must fit maxMB.
  images: { types: ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp", "image/gif"], maxMB: 10, maxOriginalMB: 25 },
  videos: { types: ["video/mp4", "video/webm", "video/quicktime"], maxMB: 30, maxSeconds: 60 },
  audios: {
    types: [
      "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac",
      "audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    ],
    maxMB: 10,
  },
};
// Some systems report no type for e.g. .m4a; fall back to the extension.
const BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/x-m4a", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav",
};
const PER_KIND = 5;
const mimeOf = (file) =>
  (file.type || BY_EXTENSION[file.name.split(".").pop().toLowerCase()] || "").split(";")[0].trim().toLowerCase();
const kindOf = (file) => Object.keys(MEDIA).find((k) => MEDIA[k].types.includes(mimeOf(file)));
const ACCEPT = [
  ...Object.values(MEDIA).flatMap((m) => m.types),
  ...Object.keys(BY_EXTENSION).map((ext) => "." + ext),
].join(",");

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

      const kinds = ["images", "videos", "audios"];
      // Resize/re-encode photos first: much smaller uploads, and no GPS/EXIF metadata.
      if (newReview.images.length) setStage("Preparing photos…");
      const images = await Promise.all(newReview.images.map((m) => compressImage(m.file, mimeOf(m.file))));
      const tooBig = images.find((f) => f.size > MEDIA.images.maxMB * 1024 * 1024);
      if (tooBig) throw new Error(`${tooBig.name} is still larger than ${MEDIA.images.maxMB} MB after compression`);
      const files = [...images, ...newReview.videos.map((m) => m.file), ...newReview.audios.map((m) => m.file)];

      if (files.length) setStage("Uploading attachments… 0%");
      const cids = await uploadMedia(files, mimeOf, (fraction) =>
        setStage(`Uploading attachments… ${Math.round(fraction * 100)}%`)
      );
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

  // Rejected files are removed from the drop area too, so nothing looks attached that isn't.
  const reject = (remove, message) => {
    toast.error(message);
    remove();
  };

  const handleChangeStatus = async ({ meta, file, remove }, status) => {
    const kind = kindOf(file);
    if (!kind) {
      if (status === "done") reject(remove, `${file.name}: that file type isn't supported`);
      return;
    }
    if (status === "done") {
      const rules = MEDIA[kind];
      const limitMB = rules.maxOriginalMB || rules.maxMB;
      if (file.size > limitMB * 1024 * 1024) return reject(remove, `${file.name} is larger than ${limitMB} MB`);
      if (newReview[kind].length >= PER_KIND) return reject(remove, `At most ${PER_KIND} ${kind} per review`);
      if (rules.maxSeconds) {
        const seconds = await videoDuration(file);
        if (seconds !== null && seconds > rules.maxSeconds + 0.5) {
          return reject(remove, `${file.name} is ${Math.round(seconds)} s long; videos can be at most ${rules.maxSeconds} s`);
        }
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
            Add photos, videos (up to {MEDIA.videos.maxSeconds} s) or audio — up to {PER_KIND} of each
          </Label>
          <Dropzone
            id="dropzone"
            onChangeStatus={handleChangeStatus}
            PreviewComponent={(props) =>
              PreviewMedia({ ...props, newReview, setNewReview: edit })
            }
            accept={ACCEPT}
            maxFiles={PER_KIND * 3}
            inputContent={(_, extra) =>
              extra.reject
                ? "Images (JPEG, PNG, WebP, GIF), video (MP4, WebM, MOV) or audio (MP3, M4A, WAV, OGG, WebM) only"
                : "Add attachments"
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
