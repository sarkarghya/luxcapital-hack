import React, { useState } from 'react';
import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import './StorePage.css';

interface Question {
    _id: string;
    text: string;
    answerCount: number;
    category: string;
    authorName?: string;
    createdAt: number;
    answers: Array<{
        text: string;
        authorName?: string;
        createdAt: number;
    }>;
}

interface Review {
    _id: string;
    authorName: string;
    rating: number;
    createdAt: number;
    text: string;
    helpful: number;
}

const StorePage: React.FC = () => {
    const [activeTab, setActiveTab] = useState<'questions' | 'reviews'>('questions');
    const [showQuestionForm, setShowQuestionForm] = useState(false);
    const [showReviewForm, setShowReviewForm] = useState(false);
    const [showAnswerForm, setShowAnswerForm] = useState<string | null>(null);
    const [expandedQuestions, setExpandedQuestions] = useState<Set<string>>(new Set());
    
    const storeId = "berkeley-bowl-west"; // In a real app, this would come from props or routing
    
    // Convex queries
    const questions = useQuery(api.questions.getQuestions, { storeId }) || [];
    const reviews = useQuery(api.reviews.getReviews, { storeId }) || [];
    
    // Convex mutations
    const createQuestion = useMutation(api.questions.createQuestion);
    const createReview = useMutation(api.reviews.createReview);
    const markHelpful = useMutation(api.reviews.markHelpful);
    const addAnswer = useMutation(api.questions.addAnswer);

    const handleQuestionSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const text = formData.get('questionText') as string;
        const category = formData.get('category') as string;
        const authorName = formData.get('authorName') as string;

        if (text.trim()) {
            await createQuestion({
                text: text.trim(),
                category,
                storeId,
                authorName: authorName.trim() || undefined,
            });
            setShowQuestionForm(false);
            e.currentTarget.reset();
        }
    };

    const handleReviewSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const text = formData.get('reviewText') as string;
        const rating = parseInt(formData.get('rating') as string);
        const authorName = formData.get('authorName') as string;

        if (text.trim() && rating && authorName.trim()) {
            await createReview({
                text: text.trim(),
                rating,
                authorName: authorName.trim(),
                storeId,
            });
            setShowReviewForm(false);
            e.currentTarget.reset();
        }
    };

    const handleMarkHelpful = async (reviewId: string) => {
        const userId = `user-${Date.now()}`; // In a real app, get from auth
        await markHelpful({ reviewId: reviewId as any, userId });
    };

    const handleAnswerSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const text = formData.get('answerText') as string;
        const authorName = formData.get('authorName') as string;

        if (text.trim() && showAnswerForm) {
            await addAnswer({
                questionId: showAnswerForm as any,
                text: text.trim(),
                authorName: authorName.trim() || undefined,
            });
            setShowAnswerForm(null);
            e.currentTarget.reset();
        }
    };

    const toggleQuestionExpansion = (questionId: string) => {
        const newExpanded = new Set(expandedQuestions);
        if (newExpanded.has(questionId)) {
            newExpanded.delete(questionId);
        } else {
            newExpanded.add(questionId);
        }
        setExpandedQuestions(newExpanded);
    };

    const renderStars = (rating: number) => {
        return Array.from({ length: 5 }, (_, i) => (
            <span key={i} className={`star ${i < rating ? 'filled' : ''}`}>
                ★
            </span>
        ));
    };

    return (
        <div className="store-page">
            <div className="store-header">
                <div className="store-logo">
                    <div className="logo-circle">
                        <span className="logo-text">BB</span>
                    </div>
                </div>
                <div className="store-info">
                    <h1>Berkeley Bowl West</h1>
                    <p className="store-address">920 Heinz Ave, Berkeley, CA 94710</p>
                    <div className="store-rating">
                        {renderStars(4)}
                        <span className="rating-text">4.2 ({reviews.length} reviews)</span>
                    </div>
                </div>
            </div>

            <div className="tab-navigation">
                <button
                    className={`tab-button ${activeTab === 'questions' ? 'active' : ''}`}
                    onClick={() => setActiveTab('questions')}
                >
                    Questions ({questions.length})
                </button>
                <button
                    className={`tab-button ${activeTab === 'reviews' ? 'active' : ''}`}
                    onClick={() => setActiveTab('reviews')}
                >
                    Reviews ({reviews.length})
                </button>
            </div>

            <div className="tab-content">
                {activeTab === 'questions' && (
                    <div className="questions-section">
                        <div className="section-header">
                            <h2>Customer Questions</h2>
                            <button 
                                className="ask-question-btn"
                                onClick={() => setShowQuestionForm(!showQuestionForm)}
                            >
                                {showQuestionForm ? 'Cancel' : 'Ask a Question'}
                            </button>
                        </div>
                        
                        {showQuestionForm && (
                            <form onSubmit={handleQuestionSubmit} className="question-form">
                                <div className="form-group">
                                    <label htmlFor="authorName">Your Name (optional)</label>
                                    <input type="text" name="authorName" placeholder="Enter your name" />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="category">Category</label>
                                    <select name="category" required>
                                        <option value="Store Info">Store Info</option>
                                        <option value="Produce">Produce</option>
                                        <option value="Bakery">Bakery</option>
                                        <option value="Grocery">Grocery</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label htmlFor="questionText">Your Question</label>
                                    <textarea 
                                        name="questionText" 
                                        required 
                                        placeholder="What would you like to know about this store?"
                                        rows={3}
                                    />
                                </div>
                                <button type="submit" className="submit-btn">Submit Question</button>
                            </form>
                        )}
                        
                        <div className="questions-list">
                            {questions.map((question) => (
                                <div key={question._id} className="question-item">
                                    <div className="question-content">
                                        <span className="question-category">{question.category}</span>
                                        <p className="question-text">{question.text}</p>
                                        <div className="question-meta">
                                            <button 
                                                className="answer-count-btn"
                                                onClick={() => toggleQuestionExpansion(question._id)}
                                            >
                                                {question.answerCount} answers {expandedQuestions.has(question._id) ? '▼' : '▶'}
                                            </button>
                                            {question.authorName && (
                                                <span className="question-author">by {question.authorName}</span>
                                            )}
                                        </div>
                                        
                                        {expandedQuestions.has(question._id) && (
                                            <div className="answers-section">
                                                <div className="answers-list">
                                                    {question.answers.map((answer, index) => (
                                                        <div key={index} className="answer-item">
                                                            <div className="answer-header">
                                                                <span className="answer-author">
                                                                    {answer.authorName || 'Anonymous'}
                                                                </span>
                                                                <span className="answer-date">
                                                                    {new Date(answer.createdAt).toLocaleDateString()}
                                                                </span>
                                                            </div>
                                                            <p className="answer-text">{answer.text}</p>
                                                        </div>
                                                    ))}
                                                </div>
                                                
                                                <div className="answer-actions">
                                                    <button 
                                                        className="add-answer-btn"
                                                        onClick={() => setShowAnswerForm(
                                                            showAnswerForm === question._id ? null : question._id
                                                        )}
                                                    >
                                                        {showAnswerForm === question._id ? 'Cancel' : 'Add Answer'}
                                                    </button>
                                                </div>
                                                
                                                {showAnswerForm === question._id && (
                                                    <form onSubmit={handleAnswerSubmit} className="answer-form">
                                                        <div className="form-group">
                                                            <label htmlFor="authorName">Your Name (optional)</label>
                                                            <input type="text" name="authorName" placeholder="Enter your name" />
                                                        </div>
                                                        <div className="form-group">
                                                            <label htmlFor="answerText">Your Answer</label>
                                                            <textarea 
                                                                name="answerText" 
                                                                required 
                                                                placeholder="Share your knowledge or experience..."
                                                                rows={3}
                                                            />
                                                        </div>
                                                        <button type="submit" className="submit-btn">Submit Answer</button>
                                                    </form>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {activeTab === 'reviews' && (
                    <div className="reviews-section">
                        <div className="section-header">
                            <h2>Customer Reviews</h2>
                            <button 
                                className="write-review-btn"
                                onClick={() => setShowReviewForm(!showReviewForm)}
                            >
                                {showReviewForm ? 'Cancel' : 'Write a Review'}
                            </button>
                        </div>
                        
                        {showReviewForm && (
                            <form onSubmit={handleReviewSubmit} className="review-form">
                                <div className="form-group">
                                    <label htmlFor="authorName">Your Name</label>
                                    <input type="text" name="authorName" required placeholder="Enter your name" />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="rating">Rating</label>
                                    <select name="rating" required>
                                        <option value="">Select a rating</option>
                                        <option value="5">5 stars - Excellent</option>
                                        <option value="4">4 stars - Good</option>
                                        <option value="3">3 stars - Average</option>
                                        <option value="2">2 stars - Poor</option>
                                        <option value="1">1 star - Terrible</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label htmlFor="reviewText">Your Review</label>
                                    <textarea 
                                        name="reviewText" 
                                        required 
                                        placeholder="Share your experience with this store..."
                                        rows={4}
                                    />
                                </div>
                                <button type="submit" className="submit-btn">Submit Review</button>
                            </form>
                        )}
                        
                        <div className="reviews-list">
                            {reviews.map((review) => (
                                <div key={review._id} className="review-item">
                                    <div className="review-header">
                                        <div className="reviewer-info">
                                            <span className="reviewer-name">{review.authorName}</span>
                                            <span className="review-date">{new Date(review.createdAt).toLocaleDateString()}</span>
                                        </div>
                                        <div className="review-rating">
                                            {renderStars(review.rating)}
                                        </div>
                                    </div>
                                    <p className="review-text">{review.text}</p>
                                    <div className="review-actions">
                                        <button 
                                            className="helpful-btn"
                                            onClick={() => handleMarkHelpful(review._id)}
                                        >
                                            👍 Helpful ({review.helpful})
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default StorePage;