import React, { useState } from "react";
import { Modal } from "reactstrap";
import useFallbackUrl from "./js/useFallbackUrl";

function ModalImage({ image }) {
  const [modal, setModal] = useState(false);
  const [src, onError] = useFallbackUrl(image);
  return (
    <>
      <div className="d-flex flex-column justify-content-center">
        <img
          className="m-1"
          style={{ height: "9rem", width: "9rem" }}
          alt="reviewImage"
          src={src}
          onError={onError}
          key={image.cid}
          onClick={() => setModal(true)}
        />
        <p style={{ textAlign: "center" }}>{image.caption}</p>
      </div>

      <Modal
        centered
        isOpen={modal}
        toggle={() => setModal((prevModal) => !prevModal)}
      >
        <img
          className="w-100"
          alt="reviewImage"
          src={src}
          onError={onError}
          key={image.cid}
        />
        <p style={{ textAlign: "center" }}>{image.caption}</p>
      </Modal>
    </>
  );
}

export default ModalImage;
