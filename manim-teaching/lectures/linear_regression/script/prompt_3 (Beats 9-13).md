Beat 9 (Linear algebra recap and challenge problems):
1.  This slide will open with the header Recap at the top. Lines 2-5 here will describe how 4 recapped pieces of the lecture will be filled in one after another.
2. First, the recap slide will fade away, and our original 2d plot of data will fade in taking up most of the screen with the line of best fit drawn onto it. Then the plot should make footer room for a bit of text saying: "We create a *parameterized* model to match our given data" (* means italitization), then another transition shifts everything to fit another line below: "Here we use a linear model, y_hat = w x + b, with w and b as our parameters" -- w and b should use the blue color that we established for parameters. After this the plot should shrink and both it and the text should move to fill in the first slot of the recap blocks. The plot should be on the left taking up ~1/3 of the horizontal space and the text should be to the right of it with reasonable breathing room (you may rescale as necessary to fit it nicely). The remaining 3 recap blocks will follow this same formula so I will only say what the plot to be shown and the text will be for each. Make sure that they are added into the correct slots of the recap slide and that none of the plots / text overlap at all. 
3. Plot: The more simple, non-linear, 2d plot with both the MAE-fit and MSE-fit lines,  do a short transition sequence to show the error bars of each and then use those to build the MAE and MSE bars for both. Do MAE first (with both lines bars being create at the same time), then do MSE the same. The text then appearing should say: "We create a Loss function, which acts as a *minimization* goal -- estimating how badly our model fits the data." The second line is: "There is a tradeoff in what each loss function captures. For example, MSE punishes outliers more."
4. Plot: This will be the two loss surfaces we showed earlier, above each should be a title of which they represent (MAE/ MSE) along with their respective formula, these can appear all simultaneously. The text: "We can map how the changing of our parameters affect the loss function -- creating a loss surface (or lanscape)". Second line, "We notice that both MSE and MAE of a linear model are convex"
5. Plot: For this just show an abridged version of the vectorized derivation of b* and w*. When shriking for the recap slide just leave the formulas for w* and b* and remove the rest. Text: "We then can calculate the optimal parameters, w* and b*, by finding where the derivative of loss is equal to 0". Then the second line: "This can be done for any convex loss surface."
6. Now we transition to another more conventional slide, titled "Extensions" -- this slide will contain two blocks which are two extension problems which will lead into the next section. For each of these the title will be bolded, with no itemization tick or indentation. The title will then have a colon, followed by a non-bolded explanation of the question. Make sure these both have breathing room around eachother. The transition order should be title 1 -> explanation 1 -> title 2 -> explanation 2.
7. Title 1: Simplified Linear Model -- Explanation 1: Consider how to construct a new weight matrix, W^~ (this notation will mean a W with a tilde-type squiggle above it, do not include anything in paranthesis on the slide), and new input matix X^~ such that: (put the remainer on a line alone, similar to centered math mode in latex) X W + b = X^~ W^~
8. Title 2: Polynomial Regression -- Explanation 2: How could we find the coefficients for a polynomial function such that it optimally fits our data to minimize MSE. (after this include a centered plot of some reasonably high degree data with a line representing a linear MSE-fit which does not fit well, and then one which is an optimal polynomial fit of the correct degree.)  

Beat 10 (Implicit bias):
1. We will first take the title 1 and explanation 1 and move (and resize as necessary) such that the title of the slide is title 1 and explanation 1 sits just beneath it, together taking up about 1/3 of the vertical space.
2. Fade out the X^~ W^~ on the right side of the equation
3. Now modify X such that it is a col vector: [X^{(1)}, ... X^{(N)}], then draw on the right hand side of the equation the correct output vector: i.e [X^(1)W + b, ... X^(N)W + b]
4. Tansform the b on the left hand side to a vector with all elements equal to b.
5. Transform the X on the left hand side such that now it is N rows and M columns (denote the i-th col and j-th row as X^(i)_j). Then change W into an appropriately sized col vector and then update the right hand side of the equation: first show the each row of the output as the linear combination of the respective weights with the inputs, but then alter it to vectorized form.
6. Now, finally alter, in the same fashion, to have multiple output dimensions -- i.e. w and b should now have some number of columns (say k). for both W and b, do not use any superscript notation, just use subscripts for the elements (two for elements of w, one for elements of b (as they repeat each row)).
7. Now we will take just the final equation, fade everything out, and move it into place near the center left. There should be no title now.
8. Next fade the right hand side of the equation and the bias term away.
9. Now divide the X and W matrices into columns and rows respectively. X should be done first and show end up as a series of col vectors each labelled x_1, ..., x_N. The weight vectors should be row vectors each labelled  W_1, ..., W_N. Neither should have specific elements any more and should just be represented as a series solid rectangles with labels (with elipses as needed).
10. Now in order 1,2, ... N, do the following: Color the i-th col of x and the i-th row of W some color not used so far, and on the right hand side of the equation add the outer product of these two to a vertical column of rectangles. It should be the same color we made the corresponding vectors, and it should be labelled X_i W_i in its center. 
11. Now add the bias matrix back, first on the left hand side of the equation, then add it to the column of rectangles.
12. Now, morph the bias matrix on the left hand side into 2 vectors, one as a col vector appended to X and another as a row vector appended to W. Each of these should be colored gray and should have a question mark in the center.
13. Now, bring the two mystery vectors from the left and the bias matrix from the right to the forefront to write an equation showing that the outer product of these two vectors equals the bias matrix. This should be brought to the front center and all the rest of the page should be darkened and faded as to look like the background.
14. Replace the two mystery vectors with the corresponding col vector of 1s and biasvector with all of the elements of a row of the bias matrix.
15. Return the mystery vectors and the bias matrix to their positions and fade everything else back in simultaneously.
16. Finally, label the new X matrix X^~ and the new W to W^~

Beat 11 (visualization and new derivation):
1. We will now fade in to a single centered plot with some linear data which clearly requires a non zero bias
2. Fade in a line which passes through the origin. Subsequently fade in an equation for it Y-hat = X * W.
3. Morph the w into the correct slope, then jiggle the slope around briefly settling on the best MSE-fit.
4. Now add a thrid dimension to the plot (at the bottom).
5. Morph the X into the row: [X 1] -- after this, shift all of the datapoint to be on the plane where the new dimension = 1. Then morph W into [W_1 W_2] -- following this change, change our line into a plane with w_2 = 0.
6. Interpolate our model's weights until it fits the data perfectly.
7. Draw the plane (in a different color than our model) where the new dimension = 1. After this highlight the intersection between our model's plane and this new one.
8. Now orient the plot such that only the 2d plot in line with the new dimension is visible (clearly showing the line of best fit at this intersection), fade out the plane of best fit when we do this.
9. We'll now move to a new slide, this will be for the derivation of the plane of best fit for matrix X^~ and W^~, show the derivation as concisely as you can following a similar progression to earlier similar derivations. 

Beat 12 (Quadratric fit):
1. Start with a 2d plot of some data sampled from a quadratic.
2. Draw the MSE-fit line -- this should be pretty terrible. When you draw the line, you should also fade in the formula for the line: i.e. yhat = xw + b
3. Now write out the equation for a quadratic model: yhat = xw_1 + x^2w_2 + b and draw the best quadratic fit of the data -- the formula should be drawn after the fit in the same color (different than the linear fit). Then morph the parameters of the model to their real values and jiggle them all around simultaneously and then settle back on the MSE-fit and morph back into letters. When you start moving the quadratic model around fade the linear model out to be background (dark gray color, similar to othertimes we highlighted one model)
4. Now, morph the formula for the quadratic model into a matrix multiplication [1, x, x^2] by [b, w_1, w_2]
5. Now, fade both models out and shift the datapoints and axes such that the datapoints are centered in the frame and they clearly have a bias (0-degree coefficient) of 0. 
6. Fade in the formula for the quadratic model, but now don't include a bias term, so just: [x, x^2] by [w_1, w_2]
7. Color the x in the formula and the x axis the same color to highlight them, then do the effect which draws a box around them at the same time.
8. We now shift to a 3d plot where the new axis will be labelled x^2. After this is shown but before the datapoints move, similarly highlight its appearance in the formula and axis 
9. Now shift the points into their appropriate spot in the 3d plot.
10. Now, show a plane representing our model in this 3d plot, interpolate it to the parameter settings of best fit. Then draw a line through the points showing it lies on the plane. Rotate the camera so that this line is clearly shown.

Beat 13 (higher dimension fit):
1. We move back to a 2d plot, shift the datapoints away from the origin, shifting the axes so it remains centered in the screen
2. now shift the datapoints so they are sampled from a 5-th degree polynomial, but there are only 7 points.
3. Shift it downward enough to accomidate a formula for the equation yhat = xw + b on the top left
4. Now fade in X^~ = [1, x] to the right of it, then replace the formula with yhat = X^~ W.
5. Now to the right of the X^~ def put the fomula for the optimal W*.
6. After that, draw in the line of best fit, it should be clearly misfit.
7. Up above, change X^~ = [1, x] to [1, x, x^2] -- after this then change X^~ to \phi(X) everywhere (first at its definition, this box highlight it, then change it everywhere else)
8. Add a legend to the plot naming each line we will draw on, the first will be a 1-degree best fit. Now add 2-degree best fit to the legend (have the legend expand downward and then fade in the label), and shortly thereafter draw in the 2nd degree best fit. When a higher degree best fit is drawn the lower degree fit lines should fade a bit until they are background (though they should all still be different colors)
9. Add degree 3, then 4, then 5 -- again for each update \phi (X), though don't allow it to overlap anything else
10. Fade out all models besides degree 5 -- also fade away the formulas on the top and resize the plot to fill the whole screen again.
11. Shift all of the datapoints slightly such that the optimal degree 5 fit reamins the same but no longer has loss of 0.
12. Now draw in the degree 7 fit (there should still be a legend at this point, but it should only be degree 5 and 7).
13. Draw error bars for each of the models (degree 7 should have 0 error)
14. Shift over the plot to make room on the right and draw in the MSE bars for each.
15. Now, fade out the error bars and add some new datapoints (sampled from the same distribution as the original but with some shifting/noise)
16. Now add error bars for these new datapoints, and draw bars for these as well for each model (the degree 7 should have much higher test loss). At the bottom of each label them Train MSE and Test MSE
17. Shift these error bars down (they should have started about 1/3 off from the bottom, shift them enough to write text above), and write the word overfitting, then draw arrows pointing at the train/test loss of the 7 degree model.
18. Fade out overfitting and draw in generalization and point at the losses of the 5-th degree model.