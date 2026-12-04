import React, { useState } from "react";
import StarRatings from "react-star-ratings";
import {
  BsFillArrowLeftCircleFill,
  BsFillArrowRightCircleFill,
} from "react-icons/bs";

import ModalImage from "./ModalImage";
import ModalVideo from "./ModalVideo";
import "./css/Review.css";
import { parseTime } from "./js/utils";
import useFallbackUrl from "./js/useFallbackUrl";

function AudioItem({ audio }) {
  const [src, onError] = useFallbackUrl(audio);
  return (
    <div className="mw-100 p-1 d-flex flex-column justify-content-center" style={{ height: "9rem" }}>
      <audio className="mw-100" controls key={src}>
        <source src={src} onError={onError} />
      </audio>
      <p style={{ textAlign: "center" }}>{audio.caption}</p>
    </div>
  );
}

function Review({ review }) {
  const path = useState(window.location.pathname);

  const [index, setIndex] = useState(
    review.images.length + review.videos.length + review.audios.length
      ? 0
      : null
  );

  const getPrevMedia = () => {
    if (index === 0) {
      setIndex(
        review.images.length + review.videos.length + review.audios.length - 1
      );
    } else {
      setIndex((prevIndex) => prevIndex - 1);
    }
  };

  const getNextMedia = () => {
    if (
      index ===
      review.images.length + review.videos.length + review.audios.length - 1
    ) {
      setIndex(0);
    } else {
      setIndex((prevIndex) => prevIndex + 1);
    }
  };

  return (
    <div className="review p-5">
      {path[0] === "/userdetails" && (
        <div>
          <div className="fw-bold">{review.name}</div>
          <div>{review.address}</div>
        </div>
      )}
      <StarRatings
        rating={review.rating}
        numberOfStars={5}
        starRatedColor="rgb(253,204,13)"
        starDimension="1rem"
      />
      <div>{parseTime(review.time)}</div>
      {review.current === false && (
        <div className="text-muted small">Earlier review by the same person · not counted in the rating</div>
      )}
      {review.contentUnavailable ? (
        <div className="text-muted fst-italic">
          This review's text couldn't be loaded or verified right now. Its rating is recorded on-chain.
        </div>
      ) : (
        <div style={{ whiteSpace: "pre-wrap" }}>{review.text}</div>
      )}

      {index !== null &&
        review.images.length + review.videos.length + review.audios.length !==
          0 && (
          <>
            <div
              style={{ height: "13rem" }}
              className={`d-flex justify-content-${
                review.images.length +
                  review.videos.length +
                  review.audios.length !==
                1
                  ? "between"
                  : "center"
              } align-items-center`}
            >
              {review.images.length +
                review.videos.length +
                review.audios.length !==
                1 && (
                <BsFillArrowLeftCircleFill
                  style={{ cursor: "pointer" }}
                  onClick={getPrevMedia}
                />
              )}
              {index < review.images.length ? (
                <ModalImage image={review.images[index]} />
              ) : index < review.images.length + review.videos.length ? (
                <ModalVideo
                  video={review.videos[index - review.images.length]}
                />
              ) : (
                index <
                  review.images.length +
                    review.videos.length +
                    review.audios.length && (
                  <AudioItem
                    audio={review.audios[index - review.images.length - review.videos.length]}
                  />
                )
              )}
              {review.images.length +
                review.videos.length +
                review.audios.length !==
                1 && (
                <BsFillArrowRightCircleFill
                  style={{ cursor: "pointer" }}
                  onClick={getNextMedia}
                />
              )}
            </div>
          </>
        )}
    </div>
  );
}

export default Review;
