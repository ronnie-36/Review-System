import React, { useState } from "react";
import { Modal } from "reactstrap";
import useFallbackUrl from "./js/useFallbackUrl";

function ModalVideo({ video }) {
  const [modal, setModal] = useState(false);
  const [src, onError] = useFallbackUrl(video);
  return (
    <>
      <div className="d-flex flex-column justify-content-center">
        <video
          className="m-1"
          key={src}
          style={{ height: "9rem", width: "9rem" }}
          onClick={() => setModal((modal) => !modal)}
        >
          <source src={src} onError={onError} />
        </video>
        <p style={{ textAlign: "center" }}>{video.caption}</p>
      </div>

      <Modal
        centered
        isOpen={modal}
        toggle={() => setModal((prevModal) => !prevModal)}
      >
        <video key={src} controls>
          <source src={src} onError={onError} />
        </video>
        <p style={{ textAlign: "center" }}>{video.caption}</p>
      </Modal>
    </>
  );
}

export default ModalVideo;
