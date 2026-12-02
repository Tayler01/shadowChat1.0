import { PrivateMediaAudio } from '../ui/PrivateMediaPlayer'
import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import React, { lazy, Suspense, useState } from 'react'
import { FailedMessage } from '../../hooks/useFailedMessages'
import { Button } from '../ui/Button'
import { VideoAttachment } from './VideoAttachment'

const ImageModal = lazy(() => import('../ui/ImageModal').then(module => ({ default: module.ImageModal })))

interface Props {
  message: FailedMessage
  onResend: (msg: FailedMessage) => void
}

export const FailedMessageItem: React.FC<Props> = ({ message, onResend }) => {
  const [showImageModal, setShowImageModal] = useState(false)
  return (
    <div className="flex space-x-2 items-start ml-12 my-2">
      <div className="bg-red-100 dark:bg-red-900/40 rounded-xl px-3 py-2">
        {(message.type === 'text' || message.type === 'command') && <div>{message.content}</div>}
        {message.type === 'image' && message.dataUrl && (
          <PrivateMediaImage
            src={message.dataUrl}
            alt={message.fileName}
            width={320}
            height={240}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="aspect-[4/3] w-[min(20rem,100%)] max-w-xs cursor-pointer rounded object-contain"
            onClick={() => setShowImageModal(true)}
          />
        )}
        {message.type === 'file' && (
          <div className="max-w-xs">
            <a href={message.dataUrl} download className="text-blue-600 underline break-all">
              {message.fileName || 'Download file'}
            </a>
          </div>
        )}
        {message.type === 'video' && message.dataUrl && (
          <VideoAttachment url={message.dataUrl} meta={message.content} />
        )}
        {message.type === 'audio' && message.dataUrl && (
          <PrivateMediaAudio controls src={message.dataUrl} className="max-w-xs" />
        )}
        <div className="text-xs text-red-500 mt-1">Failed to send</div>
        <Button size="sm" variant="ghost" onClick={() => onResend(message)} className="everyday-target-touch mt-1">
          Resend
        </Button>
      </div>
      {showImageModal && (
        <Suspense fallback={null}>
          <ImageModal
            open
            src={message.dataUrl || ''}
            alt={message.fileName}
            onClose={() => setShowImageModal(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
