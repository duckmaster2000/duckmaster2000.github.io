"""The template everyone starts from.

The first time someone runs the app, this content is copied into their own
workspace file; from then on they edit their copy (in Developer mode).

Item types:
    slide    {title, body, image?, notes?}  body: blank line = new paragraph,
                                            "- " bullet, "1. " numbered, **bold**, `code`
    youtube  {title, url, notes?}
    video    {title, path | url, notes?}    a recording on this computer, or a link to one
    link     {title, url, notes?}
    manim    {title, url, notes?}           folder rendered by Manim Teaching (holds manifest.json),
                                            relative to the app folder or absolute

version: raise it when you add a folder, and give that folder "since": <new version>.
People who already have their own copy then get the new folder once, without losing changes.
"""

TEMPLATE = {
    "name": "USAAIO Prep",
    "version": 2,
    "folders": [
        {
            "name": "Start here",
            "items": [
                {
                    "type": "slide",
                    "title": "How this app works",
                    "body": (
                        "This app is yours. Whatever you change is saved on your computer, so everyone "
                        "starts from the same template and builds their own copy.\n\n"
                        "- **Presenter mode** is for watching and teaching. Use ← and → to move between "
                        "items, and F for full screen.\n"
                        "- **Developer mode** is for building. Add slides, YouTube videos, recordings, web "
                        "pages and Manim slideshows, and sort them into folders.\n"
                        "- **Study materials** keeps your reading list.\n\n"
                        "To take your copy to another computer, open Workspace in Developer mode and export it."
                    ),
                },
                {
                    "type": "slide",
                    "title": "A suggested study path",
                    "body": (
                        "1. Python, NumPy and plotting\n"
                        "2. Linear algebra, probability and calculus\n"
                        "3. Classical machine learning: regression, classification, evaluation\n"
                        "4. Neural networks and backpropagation\n"
                        "5. Convolutional networks for images\n"
                        "6. Transformers and language models\n\n"
                        "Work through the folders roughly in this order, and practise on real datasets as you go."
                    ),
                },
            ],
        },
        {
            "name": "Manim slideshows",
            "since": 2,
            "items": [
                {
                    "type": "manim",
                    "title": "Linear Regression and Basis Expansion",
                    "url": "manim/linear_regression",
                    "notes": (
                        "By Cooper Sigrist, animated with Manim. Click the picture or press → to play the "
                        "next step, ← to go back. Jump to any of the 20 sections from the menu below the video."
                    ),
                }
            ],
        },
        {
            "name": "Neural networks",
            "items": [
                {"type": "youtube", "title": "But what is a neural network?",
                 "url": "https://www.youtube.com/watch?v=aircAruvnKk", "notes": "3Blue1Brown, Deep learning chapter 1."},
                {"type": "youtube", "title": "Gradient descent, how neural networks learn",
                 "url": "https://www.youtube.com/watch?v=IHZwWFHWa-w", "notes": "3Blue1Brown, Deep learning chapter 2."},
                {"type": "youtube", "title": "Backpropagation, intuitively",
                 "url": "https://www.youtube.com/watch?v=Ilg3gGewQ5U", "notes": "3Blue1Brown, Deep learning chapter 3."},
                {"type": "youtube", "title": "Backpropagation calculus",
                 "url": "https://www.youtube.com/watch?v=tIeHLnjs5U8", "notes": "3Blue1Brown, Deep learning chapter 4."},
                {"type": "youtube", "title": "Building micrograd",
                 "url": "https://www.youtube.com/watch?v=VMj-3S1tku0",
                 "notes": "Andrej Karpathy writes a tiny autograd engine from scratch. Code along in a notebook."},
            ],
        },
        {
            "name": "Transformers and language models",
            "items": [
                {"type": "youtube", "title": "Transformers, the tech behind LLMs",
                 "url": "https://www.youtube.com/watch?v=wjZofJX0v4M", "notes": "3Blue1Brown, Deep learning chapter 5."},
                {"type": "youtube", "title": "Attention in transformers, step by step",
                 "url": "https://www.youtube.com/watch?v=eMlx5fFNoYc", "notes": "3Blue1Brown, Deep learning chapter 6."},
                {"type": "youtube", "title": "Let's build GPT from scratch",
                 "url": "https://www.youtube.com/watch?v=kCc8FmEb1nY",
                 "notes": "Andrej Karpathy builds a small GPT in PyTorch, one piece at a time."},
            ],
        },
        {
            "name": "Math foundations",
            "items": [
                {"type": "youtube", "title": "Vectors",
                 "url": "https://www.youtube.com/watch?v=fNk_zzaMoSs",
                 "notes": "3Blue1Brown, Essence of linear algebra chapter 1."},
                {"type": "link", "title": "Mathematics for Machine Learning",
                 "url": "https://mml-book.github.io/",
                 "notes": "A free book on the linear algebra, calculus and probability behind machine learning."},
            ],
        },
    ],
    "materials": [
        {"category": "Official", "title": "USA Artificial Intelligence Olympiad", "url": "https://www.usaaio.org/",
         "note": "Contest information and announcements. USAAIO also selects Team USA for the international AI olympiads."},
        {"category": "Courses", "title": "Neural Networks: Zero to Hero", "url": "https://karpathy.ai/zero-to-hero.html",
         "note": "Build neural networks from scratch in Python, all the way up to a GPT."},
        {"category": "Courses", "title": "Machine Learning Crash Course",
         "url": "https://developers.google.com/machine-learning/crash-course",
         "note": "Google's short, practical introduction, with interactive exercises."},
        {"category": "Courses", "title": "Kaggle Learn", "url": "https://www.kaggle.com/learn",
         "note": "Bite-sized lessons on Python, pandas and machine learning, with notebooks you can run."},
        {"category": "Courses", "title": "CS231n: Deep Learning for Computer Vision", "url": "https://cs231n.github.io/",
         "note": "Stanford's course notes on neural networks and convolutional networks."},
        {"category": "Courses", "title": "CS229: Machine Learning", "url": "https://cs229.stanford.edu/",
         "note": "Stanford's machine learning course."},
        {"category": "Courses", "title": "Hugging Face LLM Course", "url": "https://huggingface.co/learn/llm-course",
         "note": "Transformers, tokenizers and fine-tuning with the Hugging Face libraries."},
        {"category": "Books", "title": "Dive into Deep Learning", "url": "https://d2l.ai/",
         "note": "A free, interactive book. Every chapter comes with code you can run."},
        {"category": "Books", "title": "Mathematics for Machine Learning", "url": "https://mml-book.github.io/",
         "note": "The linear algebra, calculus and probability you need, in one free book."},
        {"category": "Documentation", "title": "NumPy: the absolute basics",
         "url": "https://numpy.org/doc/stable/user/absolute_beginners.html",
         "note": "Arrays, indexing and broadcasting. Worth knowing cold."},
        {"category": "Documentation", "title": "scikit-learn User Guide",
         "url": "https://scikit-learn.org/stable/user_guide.html",
         "note": "Every classical model and evaluation tool, with short explanations."},
        {"category": "Documentation", "title": "PyTorch Tutorials", "url": "https://docs.pytorch.org/tutorials/",
         "note": 'Start with "Learn the Basics", then build and train your own models.'},
        {"category": "Visual explanations", "title": "3Blue1Brown: Neural networks",
         "url": "https://www.3blue1brown.com/topics/neural-networks", "note": "The full animated series on deep learning."},
        {"category": "Visual explanations", "title": "3Blue1Brown: Essence of linear algebra",
         "url": "https://www.3blue1brown.com/topics/linear-algebra",
         "note": "Linear algebra as geometry: vectors, matrices, determinants, eigenvectors."},
        {"category": "Visual explanations", "title": "Manim Community", "url": "https://docs.manim.community/",
         "note": "The open-source animation library, if you want to make math animations of your own."},
    ],
}
